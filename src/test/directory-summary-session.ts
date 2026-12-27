import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

const oldCwd = process.cwd();
const fixture = mkdtempSync(join(tmpdir(), "forge-summary-"));
const home = mkdtempSync(join(tmpdir(), "forge-summary-home-"));
process.env.FORGE_HOME = home;
process.env.FORGE_NUM_CTX = "8192";
process.env.FORGE_MAX_ITERATIONS = "3";
process.chdir(fixture);
mkdirSync("docs");
writeFileSync("docs/notes.md", "The podcast launches on Friday.");
writeFileSync(".env", "SECRET_TEST=not-for-the-model");

let completionRequests = 0;
let stall = false;
let cutOff = false;
let unsolicitedTool = false;
let fakeContent = 'Podcast launches on Friday.';
let received: Record<string, unknown> = {};
const hasOfferedTools = (request: Record<string, unknown>) => Array.isArray(request.tools) && request.tools.length > 0;
const server = createServer((req, res) => {
  if (!req.url?.endsWith("/chat/completions")) {
    req.resume();
    res.end("{}");
    return;
  }
  let body = "";
  req.on("data", (chunk) => { body += chunk; });
  req.on("end", () => {
    completionRequests++;
    received = JSON.parse(body) as Record<string, unknown>;
    res.writeHead(200, { "content-type": "text/event-stream" });
    // The fake model never requests a tool. The runtime must gather the
    // evidence first, not rely on the model's willingness to inspect.
    res.write("data: " + JSON.stringify({
      id: "summary", object: "chat.completion.chunk", created: 0,
      model: "fake", choices: [{
        index: 0, delta: { content: fakeContent, ...(unsolicitedTool ? { tool_calls: [{ index: 0, id: "unexpected", type: "function", function: { name: "read_file", arguments: JSON.stringify({path:"docs/notes.md"}) } }] } : {}) },
        finish_reason: stall ? null : cutOff ? "length" : "stop",
      }],
    }) + "\n\n");
    if (!stall) res.end("data: [DONE]\n\n");
  });
});
await new Promise<void>((resolve) => server.listen(0, resolve));
process.env.LLM_BASE_URL = `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`;
process.env.LLM_MODEL = "fake";

try {
  const { createAgentSession } = await import("../agent");
  const calls: string[] = [];
  const session = createAgentSession({
    profile: "general",
    onEvent: (event) => {
      if (event.type === "tool.completed") calls.push(event.name);
    },
  });
  const answer = await session.send("Summarize the notes in this directory");
  assert.equal(answer, "Podcast launches on Friday.");
  assert.deepEqual(calls, ["list_files", "read_file"]);
  assert.equal(completionRequests, 1);
  const messages = JSON.stringify(received.messages);
  assert.match(messages, /The podcast launches on Friday/);
  assert.match(messages, /docs\/notes.md/);
  assert.doesNotMatch(messages, /not-for-the-model/);
  assert.equal(received.tools, undefined);

  const restricted = createAgentSession({ profile: "general", allowedTools: ["list_files"] });
  assert.match(await restricted.send("Summarize the notes in this directory"), /not available/);
  assert.equal(completionRequests, 1);

  // Calibration must not replace the SDK's explicit per-run iteration cap.
  delete process.env.FORGE_MAX_ITERATIONS;
  const { runForge } = await import("../sdk");
  const caps: number[] = [];
  await runForge({
    prompt: "hello", profile: "general", maxTurns: 1, persist: false,
    onEvent: (event) => {
      if (event.type === "iteration.started") caps.push(event.maxIterations);
    },
  });
  assert.deepEqual(caps, [1]);
  assert.equal(completionRequests, 2);
  assert.equal(received.tools, undefined);

  // Explicit source analysis gathers evidence before the first model request.
  writeFileSync("docs/todo.md", "# Priority\n- [x] Already done\n- [ ] Next task");
  const sourceCalls: string[] = [];
  const routes: string[] = [];
  const source = createAgentSession({
    profile: "general",
    onEvent: (event) => {
      if (event.type === "tool.completed") sourceCalls.push(event.name);
      if (event.type === "context.selected") routes.push(event.trace.route);
    },
  });
  await source.send("Read docs/todo.md and create an action plan using only its open checklist items. Do not investigate implementation files.");
  assert.deepEqual(sourceCalls, ["read_file"]);
  assert.deepEqual(routes, ["source-analysis"]);
  assert.equal(completionRequests, 3);
  assert.equal(received.tools, undefined);
  assert.match(JSON.stringify(received.messages), /Next task/);
  assert.doesNotMatch(JSON.stringify(received.messages), /Already done/);

  const comparison = createAgentSession({ profile: "general", maxTurns: 1 });
  await comparison.send("Compare docs/todo.md with docs/notes.md");
  assert.equal(completionRequests, 4);
  assert.match(JSON.stringify(received.messages), /Next task/);
  assert.match(JSON.stringify(received.messages), /podcast launches on Friday/);

  const blocked = createAgentSession({ profile: "general", allowedTools: ["list_files"] });
  assert.match(await blocked.send("Summarize docs/todo.md"), /not available/);
  const missing = createAgentSession({ profile: "general" });
  assert.match(await missing.send("Summarize docs/missing.md"), /Could not read/);
  assert.equal(completionRequests, 4);

  const action = createAgentSession({ profile: "general" });
  await action.send("Create an action plan based on docs/todo.md");
  assert.equal(completionRequests, 5);
  assert.match(JSON.stringify(received.messages), /Next task/);
  assert.doesNotMatch(JSON.stringify(received.messages), /Already done/);
  await action.send("Create an action plan based on docs/notes.md");
  assert.match(JSON.stringify(received.messages), /podcast launches on Friday/);

  // Run the real SDK path with and without valid checklist references.
  fakeContent = "1. [L3] Next task";
  const beforeVerification = completionRequests;
  const verified = await runForge({ prompt: "Create an action plan based on docs/todo.md", profile: "general", persist: false });
  assert.equal(completionRequests, beforeVerification + 1);
  assert.equal(verified.verification?.status, "passed");
  assert.equal(verified.verification?.coveredItems, 1);
  assert.equal(verified.verification?.semanticValidation, false);

  fakeContent = "1. Invented without a source";
  const unverified = await runForge({ prompt: "Create an action plan based on docs/todo.md", profile: "general", persist: false });
  assert.equal(completionRequests, beforeVerification + 2);
  assert.equal(unverified.verification?.status, "incomplete");
  assert.deepEqual(unverified.verification?.missingRefs, ["L3"]);

  fakeContent = "Podcast launches on Friday.";
  cutOff = true;
  const partial = await runForge({ prompt: "hello", profile: "general", persist: false });
  assert.equal(partial.finishReason, "length");
  assert.equal(partial.truncated, true);
  assert.equal(partial.result, "Podcast launches on Friday.");
  assert.equal(partial.verification, undefined);
  assert.equal(partial.modelMetrics.length, 1);
  assert.equal(partial.modelMetrics[0].metrics.outcome, "completed");
  assert.equal(partial.modelMetrics[0].metrics.finishReason, "length");
  assert.equal(partial.modelMetrics[0].metrics.contentChars, fakeContent.length);
  cutOff = false;

  // Focused source questions rank before the single synthesis call.
  writeFileSync("docs/long.md", [
    "# Flowers",
    ...Array.from({ length: 600 }, () => "Orchids are flowers."),
    "# Sandbox",
    "Commands require sandbox approval.",
  ].join("\n"));
  const beforeRank = completionRequests;
  const relevantTraces: string[] = [];
  const focused = createAgentSession({
    profile: "general",
    onEvent: event => {
      if (event.type === "context.selected") relevantTraces.push(
        ...event.trace.toolResults.map(result => result.evidence?.representation ?? ""));
    },
  });
  await focused.send("What does docs/long.md say about sandbox approval?");
  assert.equal(completionRequests, beforeRank + 1);
  assert.deepEqual(relevantTraces, ["ranked-excerpts"]);
  assert.match(JSON.stringify(received.messages), /Commands require sandbox approval/);
  assert.match(JSON.stringify(received.messages), /Lines 602-603; heading: Sandbox/);
  assert.doesNotMatch(JSON.stringify(received.messages), /Orchids are flowers/);
  assert.equal(received.tools, undefined);

  // Project questions discover local docs before requesting synthesis.
  writeFileSync("docs/safety.md", "# Command permissions\nCommands require approval and sandbox confinement.");
  writeFileSync("docs/unrelated.md", "# Gardening\nA rose is a flower.");
  const beforeDiscovery = completionRequests;
  process.env.FORGE_INDEX = "1";
  process.env.FORGE_REDACT = "strict";
  const discovered: import("../session/source-discovery").DiscoveryTrace[] = [];
  const project = createAgentSession({ profile: "general", onEvent: event => {
    if (event.type === "context.selected" && event.trace.discovery) discovered.push(event.trace.discovery);
  } });
  await project.send("How does Forge enforce command permissions?");
  assert.equal(completionRequests, beforeDiscovery + 1);
  assert.ok(discovered[0]?.selected.some(source => source.path === "docs/safety.md"));
  assert.equal(discovered[0]?.ranking.method, "bm25-corpus-v1");
  assert.ok((discovered[0]?.ranking.chunks ?? 0) > 0);
  assert.equal(discovered[0]?.ranking.documents, discovered[0]?.successfulReads);
  assert.match(JSON.stringify(received.messages), /sandbox confinement/);
  assert.doesNotMatch(JSON.stringify(received.messages), /A rose is a flower/);
  assert.equal(received.tools, undefined);
  const coldIndex = discovered[0]?.index;
  if (coldIndex?.mode === "sqlite") {
    assert.equal(coldIndex.hits, 0);
    assert.ok(coldIndex.stored > 0);
  }
  await project.send("How does Forge handle zeppelinxyz?");
  assert.equal(completionRequests, beforeDiscovery + 1);
  assert.equal(discovered.at(-1)?.selected.length, 0);
  if (coldIndex?.mode === "sqlite") {
    assert.equal(discovered.at(-1)?.index.hits, coldIndex.stored);
    assert.equal(discovered.at(-1)?.index.misses, 0);
  }
  delete process.env.FORGE_INDEX;
  delete process.env.FORGE_REDACT;
  const deniedDiscovery = createAgentSession({ profile: "general", allowedTools: ["read_file"] });
  assert.match(await deniedDiscovery.send("How does Forge enforce command permissions?"), /not available/);
  assert.equal(completionRequests, beforeDiscovery + 1);

  // Opt-in planning only removes tools for explicit or self-contained requests.
  const runDirect = async (prompt: string) => {
    const calls: string[] = [];
    const traces: import("../session/evidence").ContextTrace[] = [];
    const before = completionRequests;
    const session = createAgentSession({ profile: "general", maxTurns: 4,
      allowedTools: ["read_file", "list_files"], onEvent: event => {
        if (event.type === "tool.started") calls.push(event.name);
        if (event.type === "context.selected") traces.push(event.trace);
      } });
    const answer = await session.send(prompt);
    assert.equal(completionRequests, before + 1);
    return { answer, calls, traces };
  };
  const savedPlanning = process.env.FORGE_TASK_PLANNING;
  try {
    delete process.env.FORGE_TASK_PLANNING;
    fakeContent = "42";
    const original = await runDirect("Compute 17 + 25. Reply with only the number.");
    assert.equal(original.traces[0]?.route, "agent");
    assert.ok(hasOfferedTools(received));
    process.env.FORGE_TASK_PLANNING = "1";
    unsolicitedTool = true;
    const direct = await runDirect("Compute 17 + 25. Reply with only the number.");
    assert.equal(direct.answer, "42");
    assert.deepEqual(direct.calls, []);
    assert.equal(received.tools, undefined);
    assert.equal(direct.traces[0]?.route, "direct-answer");
    assert.equal(direct.traces[0]?.taskPlan?.reason, "self-contained-calculation");
    const explicit = await runDirect("Without using tools, explain a queue.");
    assert.deepEqual(explicit.calls, []);
    assert.equal(explicit.traces[0]?.taskPlan?.reason, "explicit-no-tools");
    unsolicitedTool = false;
    const compound = await runDirect("Compute 17 + 25 and write notes.md.");
    assert.equal(compound.traces[0]?.route, "agent");
    assert.ok(hasOfferedTools(received));
    const named = await runDirect("What does docs/notes.md say about the podcast?");
    assert.equal(named.traces[0]?.route, "source-analysis");
    assert.deepEqual(named.calls, ["read_file"]);
  } finally {
    unsolicitedTool = false;
    fakeContent = "Podcast launches on Friday.";
    if (savedPlanning === undefined) delete process.env.FORGE_TASK_PLANNING;
    else process.env.FORGE_TASK_PLANNING = savedPlanning;
  }

  // Citation diagnostics use only selected active evidence and no extra model calls.
  const savedCitationVerify = process.env.FORGE_CITATION_VERIFY;
  try {
    process.env.FORGE_CITATION_VERIFY = "1";
    fakeContent = "- Podcast launches on Friday. [docs/notes.md:L1]";
    const beforeAudit = completionRequests;
    const cited = await runForge({ prompt: "What does docs/notes.md say about the podcast?", profile: "general", persist: false });
    assert.equal(completionRequests, beforeAudit + 1);
    assert.equal(cited.citationVerification?.status, "references-checked");
    assert.equal(cited.citationVerification?.validCitations, 1);
    assert.equal(cited.citationVerification?.semanticValidation, false);
    assert.equal(cited.verification, undefined);
    fakeContent = "- Podcast launches on Friday. [docs/notes.md:L999]";
    const incorrect = await runForge({ prompt: "What does docs/notes.md say about the podcast?", profile: "general", persist: false });
    assert.equal(completionRequests, beforeAudit + 2);
    assert.equal(incorrect.citationVerification?.status, "incomplete");
    assert.equal(incorrect.citationVerification?.invalidCitations, 1);
    assert.equal(incorrect.result, fakeContent);
    fakeContent = "- Insufficient evidence: No date for the second episode is documented.";
    const absent = await runForge({ prompt: "What does docs/notes.md say about the second episode?", profile: "general", persist: false });
    assert.equal(absent.citationVerification?.status, "abstention-only");
    delete process.env.FORGE_CITATION_VERIFY;
    const disabled = await runForge({ prompt: "What does docs/notes.md say about the podcast?", profile: "general", persist: false });
    assert.equal(disabled.citationVerification, undefined);
  } finally {
    fakeContent = "Podcast launches on Friday.";
    if (savedCitationVerify === undefined) delete process.env.FORGE_CITATION_VERIFY;
    else process.env.FORGE_CITATION_VERIFY = savedCitationVerify;
  }

  // A connection that has started streaming but never ends must be aborted.
  stall = true;
  process.env.FORGE_MODEL_DEADLINE_MS = "350";
  try {
    let metrics: import("../session/model-request").ModelMetrics | undefined;
    const slow = createAgentSession({ profile: "general", maxTurns: 1, onEvent: event => {
      if (event.type === "model.finished") metrics = event.metrics;
    } });
    await assert.rejects(slow.send("hello"), /Model response exceeded/);
    assert.equal(metrics?.outcome, "deadline");
    assert.ok((metrics?.chunks ?? 0) > 0);
  } finally {
    delete process.env.FORGE_MODEL_DEADLINE_MS;
  }
} finally {
  server.close();
  process.chdir(oldCwd);
  rmSync(fixture, { recursive: true, force: true });
  rmSync(home, { recursive: true, force: true });
}

console.log("directory-summary-session: ok");
process.exit(0);

