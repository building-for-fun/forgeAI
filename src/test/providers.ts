import assert from "node:assert/strict";
import { mkdtempSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.FORGE_HOME = mkdtempSync(join(tmpdir(), "forge-providers-"));
delete process.env.OPENAI_API_KEY;

const { resolveModel, providerOf, saveProvider, removeProvider, listAllModels, providersPath, allProviders } =
  await import("../providers");
const { parseProviderArgs } = await import("../cli/provider-manage");

// Plain and unknown-prefix refs stay on the local endpoint.
assert.equal(resolveModel("forge-fast").provider, "ollama");
assert.equal(resolveModel("ollama/qwen3:4b").model, "qwen3:4b");
assert.equal(resolveModel("hf.co/user/model").provider, "ollama");
assert.equal(providerOf("openai/gpt-4o"), "openai");
assert.equal(providerOf("llama3"), "ollama");

// A hosted preset without a key fails with an actionable message.
assert.throws(() => resolveModel("openai/gpt-4o"), /OPENAI_API_KEY/);
process.env.OPENAI_API_KEY = "sk-test";
const openai = resolveModel("openai/gpt-4o");
assert.deepEqual([openai.provider, openai.model, openai.local], ["openai", "gpt-4o", false]);
assert.equal(resolveModel("openrouter-x/y").provider, "ollama");

// Custom OpenAI-compatible server: model listing and key forwarding.
let seenAuth = "";
const server = createServer((req, res) => {
  seenAuth = String(req.headers.authorization);
  res.setHeader("content-type", "application/json");
  if (req.url?.endsWith("/models")) {
    res.end(JSON.stringify({ data: [{ id: "big-model" }, { id: "small" }] }));
  } else {
    res.end(
      JSON.stringify({ id: "1", object: "chat.completion", created: 0, model: "big-model",
        choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: "pong" } }] })
    );
  }
});
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
const port = (server.address() as { port: number }).port;

try {
  saveProvider("mine", { baseUrl: `http://127.0.0.1:${port}/v1`, apiKey: "secret-key" });
  assert.equal(statSync(providersPath()).mode & 0o777, 0o600);
  assert.throws(() => saveProvider("ollama", { baseUrl: "http://x" }));

  const mine = resolveModel("mine/big-model");
  const reply = await mine.client.chat.completions.create({
    model: mine.model,
    messages: [{ role: "user", content: "ping" }],
  });
  assert.equal(reply.choices[0].message.content, "pong");
  assert.equal(seenAuth, "Bearer secret-key");

  const refs = (await listAllModels()).map((m) => m.ref);
  assert.ok(refs.includes("mine/big-model") && refs.includes("mine/small"));
  assert.ok(!refs.includes("anthropic/x"));

  assert.equal(removeProvider("mine"), true);
  assert.equal(allProviders().mine, undefined);
} finally {
  server.close();
}

// CLI parsing.
assert.deepEqual(parseProviderArgs(["x", "--url", "https://a.test/v1", "--key-env", "K", "--models", "a, b", "--context", "64000"]), {
  name: "x",
  config: { baseUrl: "https://a.test/v1", apiKeyEnv: "K", models: ["a", "b"], contextTokens: 64000 },
});
assert.throws(() => parseProviderArgs(["x", "--context", "abc"]));
assert.throws(() => parseProviderArgs(["x", "--nope"]));

console.log("providers: ok");
