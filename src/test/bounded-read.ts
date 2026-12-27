import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, symlinkSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readFileTool } from "../tools/filesystem/read-file";
const cwd = process.cwd(), fixture = mkdtempSync(join(tmpdir(), "forge-bounded-read-"));
try {
  process.chdir(fixture);
  writeFileSync("small.md", "a\nb\nc");
  assert.equal(await readFileTool("small.md", undefined, undefined, 5), "a\nb\nc");
  await assert.rejects(readFileTool("small.md", undefined, undefined, 4), /bounded read limit/);
  assert.equal(await readFileTool("small.md", 2, 2, 5), "Lines 2-2 of 3:\n2: b");
  await assert.rejects(readFileTool("small.md", undefined, undefined, 0), /Invalid bounded read size/);
  symlinkSync("small.md", "link.md");
  await assert.rejects(readFileTool("link.md", undefined, undefined, 5), /non-symlink/);
  writeFileSync(".env", "SECRET=not-read");
  await assert.rejects(readFileTool(".env", undefined, undefined, 100), /sensitive/);
} finally {
  process.chdir(cwd);
  rmSync(fixture, {recursive:true,force:true});
}
console.log("bounded-read: ok");
