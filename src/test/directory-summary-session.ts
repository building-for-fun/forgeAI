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
let received: Record<string, unknown> = {};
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
        index: 0, delta: { content: "Podcast launches on Friday." },
        finish_reason: "stop",
      }],
    }) + "\n\n");
    res.end("data: [DONE]\n\n");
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
} finally {
  server.close();
  process.chdir(oldCwd);
  rmSync(fixture, { recursive: true, force: true });
  rmSync(home, { recursive: true, force: true });
}

console.log("directory-summary-session: ok");
process.exit(0);
