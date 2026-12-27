import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";

process.env.FORGE_HOME = mkdtempSync(join(tmpdir(), "forge-ptools-"));

// Fake OpenAI-compatible server: first reply asks for tool calls, then answers.
let requests = 0;
let plan: { name: string; args: string }[] = [];
const server = createServer((req, res) => {
  req.resume();
  req.on("end", () => {
    const chunk = (delta: object, finish: string | null = null) =>
      `data: ${JSON.stringify({
        id: "x",
        object: "chat.completion.chunk",
        created: 0,
        model: "fake",
        choices: [{ index: 0, delta, finish_reason: finish }],
      })}\n\n`;

    res.writeHead(200, { "content-type": "text/event-stream" });

    if (requests++ === 0) {
      plan.forEach((call, i) => {
        res.write(
          chunk({
            tool_calls: [
              {
                index: i,
                id: `call_${i}`,
                type: "function",
                function: { name: call.name, arguments: call.args },
              },
            ],
          })
        );
      });
      res.write(chunk({}, "tool_calls"));
    } else {
      res.write(chunk({ content: "done" }));
      res.write(chunk({}, "stop"));
    }

    res.end("data: [DONE]\n\n");
  });
});
await new Promise<void>((r) => server.listen(0, r));
process.env.LLM_BASE_URL = `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`;
process.env.FORGE_NUM_CTX = "8192";

const { toolRegistry } = await import("../tools/index");
const { defineTool, success } = await import("../tools/types");
const { AgentSession } = await import("../session/agent-session");

const log: string[] = [];
const make = (name: string, access: "read" | "write", ms: number) =>
  defineTool({
    name,
    description: name,
    access,
    schema: z.strictObject({ id: z.string().describe("id") }),
    autoApprove: () => true,
    async execute({ id }) {
      log.push(`start ${id}`);
      await new Promise((r) => setTimeout(r, ms));
      log.push(`end ${id}`);
      return success(`result ${id}`);
    },
    ...(access === "write"
      ? { prepare: async () => ({ preview: "p", apply: async () => success("ok") }) }
      : {}),
  });

toolRegistry.register(make("slow_a", "read", 300));
toolRegistry.register(make("slow_b", "read", 300));

async function run(calls: { name: string; args: string }[]) {
  requests = 0;
  plan = calls;
  log.length = 0;
  const session = new AgentSession("test", { allowedTools: ["slow_a", "slow_b"] });
  const start = Date.now();
  const answer = await session.send("go");

  return { answer, ms: Date.now() - start };
}

// Independent reads overlap.
const par = await run([
  { name: "slow_a", args: '{"id":"1"}' },
  { name: "slow_b", args: '{"id":"2"}' },
]);
assert.equal(par.answer, "done");
assert.deepEqual(log.slice(0, 2), ["start 1", "start 2"]);
assert.ok(par.ms < 580, `expected overlap, took ${par.ms}ms`);

// A tool hidden by the per-turn allowlist cannot execute even if the model
// sends a native function call anyway (including the parallel-read path).
requests = 0;
plan = [
  { name: "slow_b", args: '{"id":"hidden"}' },
  { name: "slow_a", args: '{"id":"visible"}' },
];
log.length = 0;
const scoped = new AgentSession("test", { allowedTools: ["slow_a", "slow_b"] });
assert.equal(await scoped.send("go", undefined, { onlyTools: ["slow_a"] }), "done");
assert.deepEqual(log, ["start visible", "end visible"]);

server.close();
console.log("parallel-tools ok");
process.exit(0);

