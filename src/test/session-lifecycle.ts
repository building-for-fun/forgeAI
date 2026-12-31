import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const home = mkdtempSync(join(tmpdir(), "forge-session-lifecycle-"));
let markHeldRequestStarted!: () => void;
const heldRequestStarted = new Promise<void>((resolve) => {
  markHeldRequestStarted = resolve;
});

function writeCompletion(res: import("node:http").ServerResponse, answer: string): void {
  res.writeHead(200, {
    "content-type": "text/event-stream",
    "cache-control": "no-cache",
    connection: "keep-alive",
  });
  res.write(
    "data: " +
      JSON.stringify({
        id: "chatcmpl-session-test",
        object: "chat.completion.chunk",
        created: 1,
        model: "lifecycle-test",
        choices: [
          {
            index: 0,
            delta: { role: "assistant", content: answer },
            finish_reason: null,
          },
        ],
      }) +
      "\n\n"
  );
  res.write(
    "data: " +
      JSON.stringify({
        id: "chatcmpl-session-test",
        object: "chat.completion.chunk",
        created: 1,
        model: "lifecycle-test",
        choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
        usage: { prompt_tokens: 5, completion_tokens: 2, total_tokens: 7 },
      }) +
      "\n\n"
  );
  res.end("data: [DONE]\n\n");
}

let holdNextProviderRequest = true;
const receivedRequestPaths: string[] = [];

const server = createServer((req, res) => {
  receivedRequestPaths.push(`${req.method ?? "UNKNOWN"} ${req.url ?? "/"}`);
  let raw = "";
  req.setEncoding("utf8");
  req.on("data", (chunk) => {
    raw += chunk;
  });
  req.on("end", () => {
    // Hold the first provider completion request, independent of how the
    // runtime serializes or enriches the user message in its context.
    if (
      holdNextProviderRequest &&
      req.method === "POST" &&
      req.url?.endsWith("/chat/completions")
    ) {
      holdNextProviderRequest = false;
      res.writeHead(200, {
        "content-type": "text/event-stream",
        "cache-control": "no-cache",
        connection: "keep-alive",
      });
      res.flushHeaders();
      markHeldRequestStarted();
      return;
    }

    const body = JSON.parse(raw);
    const messages: Array<{ role?: string; content?: unknown }> =
      Array.isArray(body.messages) ? body.messages : [];
    // The runtime may append a final-instruction user message. Respond to the
    // original prompt that started this session turn, not that instruction.
    const firstUser = messages.find((message) => message.role === "user");
    const prompt = typeof firstUser?.content === "string" ? firstUser.content : "";

    writeCompletion(res, "answer:" + prompt);
  });
});

await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
const address = server.address();
if (!address || typeof address === "string") {
  throw new Error("Could not start the local provider stub");
}

process.env.FORGE_HOME = home;
process.env.LLM_BASE_URL = "http://127.0.0.1:" + address.port + "/v1";
process.env.LLM_API_KEY = "forge-test-key";
process.env.LLM_TIMEOUT_MS = "5000";
process.env.FORGE_MODEL_DEADLINE_MS = "10000";
process.env.FORGE_NUM_CTX = "8192";
process.env.FORGE_AUDIT = "0";

try {
  const { createAgentSession } = await import("../sdk");
  const firstOutcomes: string[] = [];
  const secondOutcomes: string[] = [];
  const first = createAgentSession({
    profile: "code", // Exercise the provider-backed agent path; "general" may short-circuit this prompt.
    maxTurns: 1,
    onEvent: (event) => {
      if (event.type === "model.finished") firstOutcomes.push(event.metrics.outcome);
    },
  });
  const second = createAgentSession({
    profile: "general",
    maxTurns: 1,
    onEvent: (event) => {
      if (event.type === "model.finished") secondOutcomes.push(event.metrics.outcome);
    },
  });
  first.setModel("lifecycle-test");
  second.setModel("lifecycle-test");

  const abort = new AbortController();
  console.log("session-lifecycle: waiting for held request");
  const cancelled = first.send("hold-until-aborted", abort.signal);
  await Promise.race([
    heldRequestStarted,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error(
        "Timed out waiting for held provider request; received: " +
          (receivedRequestPaths.join(", ") || "no HTTP requests")
      )), 10_000)
    ),
  ]);
  console.log("session-lifecycle: held request started");

  await assert.rejects(
    first.send("same session must reject a concurrent turn"),
    /already processing/
  );

  console.log("session-lifecycle: checking independent session");
  const independentAnswer = await second.send("independent-session");
  assert.equal(independentAnswer, "answer:independent-session");
  assert.equal(second.getTurnCount(), 1);
  assert.deepEqual(secondOutcomes, ["completed"]);

  console.log("session-lifecycle: aborting first session");
  abort.abort(new Error("test cancellation"));
  await assert.rejects(cancelled, /test cancellation/);
  assert.deepEqual(firstOutcomes, ["aborted"]);
  assert.equal(first.getTurnCount(), 0);

  // A cancelled turn releases the session's busy guard; it can be used again.
  console.log("session-lifecycle: retrying first session");
  const retry = await first.send("first-session-retry");
  assert.equal(retry, "answer:first-session-retry");
  assert.equal(first.getTurnCount(), 1);
  assert.deepEqual(firstOutcomes, ["aborted", "completed"]);

  // The first session's cancellation did not cancel or mutate the second.
  assert.equal(second.getTurnCount(), 1);
  assert.equal(second.getUsage().completionTokens, 2);

  console.log("session-lifecycle: ok");
} finally {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  rmSync(home, { recursive: true, force: true });
}
