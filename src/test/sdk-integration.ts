import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const home = mkdtempSync(join(tmpdir(), "forge-sdk-integration-"));
const server = createServer((req, res) => {
  let raw = "";

  req.setEncoding("utf8");
  req.on("data", (chunk) => {
    raw += chunk;
  });
  req.on("end", () => {
    const body = JSON.parse(raw);
    requests.push(body);
    res.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      connection: "keep-alive",
    });
    res.write(
      "data: " +
        JSON.stringify({
          id: "chatcmpl-sdk-test",
          object: "chat.completion.chunk",
          created: 1,
          model: "forge-test",
          choices: [
            {
              index: 0,
              delta: { role: "assistant", content: "sdk-integration-ok" },
              finish_reason: null,
            },
          ],
        }) +
        "\n\n"
    );
    res.write(
      "data: " +
        JSON.stringify({
          id: "chatcmpl-sdk-test",
          object: "chat.completion.chunk",
          created: 1,
          model: "forge-test",
          choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
          usage: { prompt_tokens: 17, completion_tokens: 2, total_tokens: 19 },
        }) +
        "\n\n"
    );
    res.end("data: [DONE]\n\n");
  });
});

const requests: Array<Record<string, unknown>> = [];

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
  const [{ runForge }, { listSessions }, { resolveProjectRoot }] = await Promise.all([
    import("../sdk"),
    import("../session/store"),
    import("../permissions/trust"),
  ]);

  const events: string[] = [];
  const result = await runForge({
    prompt: "Return the exact phrase requested by this integration test.",
    model: "forge-test",
    profile: "code",
    maxTurns: 1,
    onEvent: (event) => events.push(event.type),
  });

  assert.equal(result.result, "sdk-integration-ok");
  assert.equal(result.finishReason, "stop");
  assert.equal(result.modelMetrics.length, 1);
  assert.equal(result.modelMetrics[0].metrics.outcome, "completed");
  assert.deepEqual(result.modelMetrics[0].metrics.providerUsage, {
    promptTokens: 17,
    completionTokens: 2,
  });
  assert.equal(result.usage.promptTokens, 17);
  assert.equal(result.usage.completionTokens, 2);
  assert.ok(events.includes("turn.completed"));
  assert.equal(requests.length, 1);
  assert.equal(requests[0].model, "forge-test");

  const root = resolveProjectRoot(process.cwd());
  const saved = listSessions(root);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].id, result.sessionId);
  assert.equal(saved[0].turns[0][0].content, "Return the exact phrase requested by this integration test.");
  assert.equal(saved[0].turns[0][1].content, "sdk-integration-ok");

  const key = createHash("sha256").update(root).digest("hex").slice(0, 16);
  const sessionFile = join(home, "sessions", key, result.sessionId + ".json");
  assert.equal(statSync(sessionFile).mode & 0o777, 0o600);

  console.log("sdk-integration: ok");
} finally {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  rmSync(home, { recursive: true, force: true });
}
