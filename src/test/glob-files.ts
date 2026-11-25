import assert from "node:assert/strict";
import { globFilesTool } from "../tools/filesystem/glob-files";

const parse = async (p: string, d?: string) =>
  JSON.parse(await globFilesTool(p, d)) as { files: string[]; truncated: boolean };

const tools = await parse("*.tool.ts", "src/tools/filesystem");
assert.ok(tools.files.includes("src/tools/filesystem/glob-files.tool.ts"));
assert.ok(tools.files.every((f) => f.endsWith(".tool.ts")));

const all = await parse("**/*.ts");
assert.ok(all.files.length > 0);
assert.ok(all.files.every((f) => !f.includes("node_modules")));

await assert.rejects(globFilesTool("../*"), /'\.\.'/);
await assert.rejects(globFilesTool("/etc/*"), /relative/);
await assert.rejects(globFilesTool("*", ".."), /outside/);
await assert.rejects(globFilesTool("*", "node_modules"), /ignored/);

console.log("glob-files: ok");
