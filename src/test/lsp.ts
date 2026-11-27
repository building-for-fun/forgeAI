import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "forge-lsp-"));
process.chdir(dir);
process.env.FORGE_SANDBOX = "off";

// A tiny fake language server speaking LSP framing over stdio.
const server = join(dir, "fake-lsp.mjs");
writeFileSync(server, `
let buf = Buffer.alloc(0);
const send = (m) => { const b = JSON.stringify(m); process.stdout.write("Content-Length: " + Buffer.byteLength(b) + "\\r\\n\\r\\n" + b); };
process.stdin.on("data", (c) => {
  buf = Buffer.concat([buf, c]);
  for (;;) {
    const h = buf.indexOf("\\r\\n\\r\\n"); if (h < 0) return;
    const n = Number(/Content-Length: (\\d+)/.exec(buf.subarray(0, h).toString())[1]);
    if (buf.length < h + 4 + n) return;
    const m = JSON.parse(buf.subarray(h + 4, h + 4 + n).toString()); buf = buf.subarray(h + 4 + n);
    if (m.id === undefined) { if (m.method === "exit") process.exit(0); continue; }
    const uri = m.params?.textDocument?.uri ?? "file:///x";
    const r = {
      initialize: { capabilities: {} },
      shutdown: null,
      "textDocument/definition": [{ uri, range: { start: { line: 2, character: 4 }, end: { line: 2, character: 7 } } }],
      "textDocument/references": [
        { uri, range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } } },
        { uri, range: { start: { line: 5, character: 2 }, end: { line: 5, character: 3 } } }],
      "textDocument/hover": { contents: { kind: "markdown", value: "const foo: number" } },
      "textDocument/documentSymbol": [{ name: "Foo", kind: 5, range: { start: { line: 0, character: 0 }, end: { line: 9, character: 0 } },
        children: [{ name: "bar", kind: 6, range: { start: { line: 1, character: 2 }, end: { line: 3, character: 3 } } }] }],
      "textDocument/rename": { changes: { [uri]: [
        { range: { start: { line: 0, character: 13 }, end: { line: 0, character: 16 } }, newText: m.params.newName },
        { range: { start: { line: 1, character: 2 }, end: { line: 1, character: 5 } }, newText: m.params.newName }] } },
      "workspace/symbol": [{ name: "Foo", kind: 5, location: { uri, range: { start: { line: 0, character: 0 }, end: { line: 0, character: 3 } } } }],
    }[m.method];
    send({ jsonrpc: "2.0", id: m.id, result: r ?? null });
  }
});
`);
chmodSync(server, 0o755);
writeFileSync(join(dir, "a.ts"), "export class Foo {\n  bar() {}\n}\n");
writeFileSync(join(dir, ".env"), "SECRET=1\n");

// Use "node" as the "installed" server binary.
process.env.FORGE_LSP_TYPESCRIPT = `node ${server}`;

const { lspQuery, stopLspServers } = await import("../lsp/manager");
const { lsp } = await import("../tools/lsp/lsp.tool");

assert.equal(await lspQuery({ action: "definition", path: "a.ts", line: 1, character: 1 }), "a.ts:3:5");
assert.equal(
  await lspQuery({ action: "references", path: "a.ts", line: 1, character: 14 }),
  "a.ts:1:1\na.ts:6:3"
);
assert.equal(await lspQuery({ action: "hover", path: "a.ts", line: 1, character: 14 }), "const foo: number");
assert.equal(await lspQuery({ action: "symbols", path: "a.ts" }), "class Foo:1\n  method bar:2");
assert.match(await lspQuery({ action: "workspace_symbols", query: "Foo" }), /class Foo/);

// Guards: position required, project-only, no sensitive files, unknown languages.
await assert.rejects(lspQuery({ action: "hover", path: "a.ts" }), /line and character/);
await assert.rejects(lspQuery({ action: "symbols", path: "../x.ts" }), /outside the project/);
assert.match(await lspQuery({ action: "symbols", path: "notes.txt" }), /No language server/);

// A missing server gives install guidance instead of crashing.
process.env.FORGE_LSP_PYTHON = "definitely-not-a-real-server --stdio";
assert.match(await lspQuery({ action: "symbols", path: "a.py" }), /not installed/);

// Tool wrapper returns failures as results, not throws.
const bad = await lsp.run({ action: "hover", path: "a.ts" });
assert.equal(bad.status, "error");

// Rename: preview diff, then apply on approval.
const { prepareLspRename } = await import("../lsp/rename");
const { readFileSync } = await import("node:fs");
const plan = await prepareLspRename({ path: "a.ts", line: 1, character: 14, newName: "Baz" });
assert.match(plan.preview, /-export class Foo/);
assert.match(plan.preview, /\+export class Baz/);
assert.equal(readFileSync(join(dir, "a.ts"), "utf8"), "export class Foo {\n  bar() {}\n}\n");
assert.equal((await plan.apply()).status, "success");
assert.equal(readFileSync(join(dir, "a.ts"), "utf8"), "export class Baz {\n  Baz() {}\n}\n");

await stopLspServers();
console.log("lsp ok");
