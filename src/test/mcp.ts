import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const home = mkdtempSync(join(tmpdir(), "forge-mcp-"));
process.env.FORGE_HOME = home;

// A tiny stdio MCP server with one read-only and one write tool.
const serverFile = join(home, "server.mjs");
writeFileSync(
  serverFile,
  `import { McpServer } from "${process.cwd()}/node_modules/@modelcontextprotocol/sdk/dist/esm/server/mcp.js";
import { StdioServerTransport } from "${process.cwd()}/node_modules/@modelcontextprotocol/sdk/dist/esm/server/stdio.js";
import { z } from "${process.cwd()}/node_modules/zod/index.js";
const s = new McpServer({ name: "demo", version: "1.0.0" });
s.registerTool("echo", { description: "Echo", inputSchema: { text: z.string() }, annotations: { readOnlyHint: true } },
  async ({ text }) => ({ content: [{ type: "text", text }] }));
s.registerTool("boom", { description: "Fails", inputSchema: {} },
  async () => ({ isError: true, content: [{ type: "text", text: "nope" }] }));
await s.connect(new StdioServerTransport());
`
);
writeFileSync(
  join(home, "mcp.json"),
  JSON.stringify({
    mcpServers: {
      demo: { command: process.execPath, args: [serverFile] },
      broken: { command: "definitely-not-a-command-xyz" },
      "bad name!": { command: "x" },
    },
  })
);

const { startMcp, stopMcp, mcpToolName } = await import("../mcp/client");
const { toolRegistry } = await import("../tools");

assert.equal(mcpToolName("my srv", "do.it"), "mcp__my_srv__do_it");
assert.ok(mcpToolName("a", "x".repeat(200)).length <= 64);

try {
  const statuses = await startMcp();
  const demo = statuses.find((s) => s.name === "demo");

  assert.equal(demo?.state, "connected");
  assert.deepEqual(demo?.tools.sort(), ["mcp__demo__boom", "mcp__demo__echo"]);
  // Starting the singleton manager twice reuses its connected status snapshot.
  const repeatedStart = await startMcp();
  assert.equal(repeatedStart, statuses);
  assert.equal(repeatedStart.filter((s) => s.state === "connected").length, 1);

  // Servers run in the OS sandbox when one exists.
  const { sandboxBackend, sandboxMode } = await import("../security/sandbox");
  assert.equal(demo?.sandboxed, Boolean(sandboxBackend()) && sandboxMode() !== "off");
  assert.equal(statuses.find((s) => s.name === "broken")?.state, "failed");
  assert.ok(!statuses.some((s) => s.name === "bad name!"));

  // readOnlyHint maps to a read tool; everything else needs approval.
  assert.ok(toolRegistry.isReadOnly("mcp__demo__echo"));
  assert.ok(!toolRegistry.isReadOnly("mcp__demo__boom"));

  const echo = await toolRegistry.execute("mcp__demo__echo", JSON.stringify({ text: "hi" }));
  assert.deepEqual(echo, { status: "success", message: "hi" });

  const missing = await toolRegistry.execute("mcp__demo__echo", "{}");
  assert.equal(missing.status, "error");
  assert.match(missing.message, /missing text/);

  // Write tools without approval must not run (no handler => test prompt denied).
  let asked = "";
  toolRegistry.setApprovalHandler(async ({ preview }) => {
    asked = preview;
    return true;
  });
  const boom = await toolRegistry.execute("mcp__demo__boom", "{}");
  assert.ok(asked.includes("demo/boom"));
  assert.deepEqual(boom, { status: "error", message: "nope" });

  console.log("mcp: ok");
} finally {
  // Shutdown is safe to call repeatedly and does not leak a child process.
  await stopMcp();
  await stopMcp();
}
