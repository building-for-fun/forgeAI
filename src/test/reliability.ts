import assert from "node:assert/strict";
import { extractTextToolCall } from "../session/text-tool-call";
import { budgetFromContext, parseModelParameters } from "../session/limits";
import { ToolRegistry } from "../tools/registry";

const names = ["read_file", "list_files"];

assert.deepEqual(
  extractTextToolCall('{"name":"read_file","arguments":{"path":"a"}}', names),
  { name: "read_file", arguments: '{"path":"a"}' }
);
assert.equal(
  extractTextToolCall(
    '```json\n{"name":"list_files","parameters":{}}\n```',
    names
  )?.name,
  "list_files"
);
assert.equal(
  extractTextToolCall('<tool_call>{"name":"read_file","arguments":{}}</tool_call>', names)?.name,
  "read_file"
);
assert.equal(extractTextToolCall('{"name":"rm","arguments":{}}', names), null);
assert.equal(extractTextToolCall("hello", names), null);

assert.deepEqual(parseModelParameters("num_ctx   8192\nnum_predict 512"), {
  numCtx: 8192,
  numPredict: 512,
});
assert.ok(budgetFromContext(8192).request > budgetFromContext(4096).request);
assert.ok(budgetFromContext(512).request >= 6000);

const result = await new ToolRegistry().execute("nope", "{}");
assert.match(JSON.stringify(result), /Unknown tool/);

import { THEMES, resolveThemeName } from "../tui/theme";
assert.equal(resolveThemeName("light"), "light");
assert.equal(resolveThemeName("nope"), "forest");
for (const t of Object.values(THEMES)) {
  assert.deepEqual(Object.keys(t).sort(), Object.keys(THEMES.forest).sort());
}

import { extractImagePaths, loadImageFile, readClipboardImage } from "../images";
import { withImages } from "../session/agent-session";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

assert.deepEqual(
  extractImagePaths('look at @a.png, "/tmp/my shot.JPG" and b\\ c.webp now'),
  ["a.png", "/tmp/my shot.JPG", "b c.webp"]
);
assert.deepEqual(extractImagePaths("no images in notes.txt"), []);

const dir = mkdtempSync(join(tmpdir(), "forge-imgtest-"));
writeFileSync(join(dir, "x.png"), Buffer.from([137, 80, 78, 71]));
const img = await loadImageFile("x.png", dir);
assert.equal(img?.mime, "image/png");
assert.equal(img?.data, Buffer.from([137, 80, 78, 71]).toString("base64"));
assert.equal(await loadImageFile("missing.png", dir), null);
assert.equal(await loadImageFile("x.txt", dir), null);

const multi = withImages(
  [
    { role: "system", content: "s" },
    { role: "user", content: "hello [attached images: x.png]" },
  ],
  "hello",
  [img!]
);
const content = multi[1].content as { type: string }[];
assert.deepEqual(content.map((p) => p.type), ["text", "image_url"]);

import { renderModelfile, tunedTag } from "../modelfile";
assert.equal(tunedTag("qwen3:4b-instruct"), "forge-fast");
assert.equal(tunedTag("llama3.2:3b"), "forge-llama3.2-3b");
assert.equal(tunedTag("library/Foo:latest"), "forge-library-foo");
assert.match(renderModelfile("# c\nFROM a:b\nPARAMETER x 1", "c:d"), /^FROM c:d$/m);

import { VISION_BASE } from "../modelfile";
import { readFileSync } from "node:fs";
assert.match(readFileSync("ollama/Modelfile", "utf8"), new RegExp(`^FROM ${VISION_BASE}$`, "m"));

console.log("clipboard image:", (await readClipboardImage()) ? "yes" : "none");

console.log("All reliability tests passed!");

import { contextFromError as ctxFromErr } from "../session/limits";
assert.equal(
  ctxFromErr(new Error('400 {"error":{"message":"request (8200 tokens) exceeds the available context size (8192 tokens), try increasing it","type":"exceed_context_size_error","n_prompt_tokens":8200,"n_ctx":8192}}')),
  8192
);
assert.equal(ctxFromErr(new Error("boom")), undefined);
console.log("context error parsing ok");

import { appleUsableBytes, fitContext, parseModelShape } from "../hardware";
const GiB = 1024 ** 3;
const shape = parseModelShape(
  {
    "general.architecture": "qwen3",
    "qwen3.block_count": 36,
    "qwen3.attention.head_count": 32,
    "qwen3.attention.head_count_kv": 8,
    "qwen3.attention.key_length": 128,
    "qwen3.attention.value_length": 128,
    "qwen3.context_length": 262144,
  },
  2.5 * GiB
)!;
assert.equal(shape.kvBytesPerToken, 36 * 8 * 256 * 2);
assert.equal(parseModelShape({}, 1), undefined);
const big = fitContext({ usableBytes: appleUsableBytes(48 * GiB), description: "" }, shape);
const small = fitContext({ usableBytes: 4 * GiB, description: "" }, shape);
assert.equal(big, 32768);
assert.ok(small >= 2048 && small < big && small % 1024 === 0);

import { loadedOllamaContext } from "../session/limits";
const psServer = (await import("node:http")).createServer((_req, res) => {
  res.end(JSON.stringify({ models: [{ name: "m:latest", context_length: 32768 }] }));
});
await new Promise<void>((r) => psServer.listen(0, r));
const psRoot = `http://127.0.0.1:${(psServer.address() as { port: number }).port}`;
assert.equal(await loadedOllamaContext("m", psRoot), 32768);
assert.equal(await loadedOllamaContext("other", psRoot), undefined);
psServer.close();
