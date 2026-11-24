import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, access } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { ChangeLog } from "../session/changes";

const dir = await mkdtemp(join(tmpdir(), "forge-changes-"));
process.chdir(dir);
const log = new ChangeLog();

await writeFile("a.txt", "one\ntwo\n");

let s = log.begin("a.txt")!;
await writeFile("a.txt", "one\nTWO\n");
log.commit(s);

s = log.begin("b.txt")!;
await writeFile("b.txt", "new\n");
log.commit(s);

assert.equal(log.begin("../x"), null);
assert.deepEqual(log.files(), ["a.txt", "b.txt"]);

const diff = log.diff();
assert.ok(diff.includes("-two") && diff.includes("+TWO"));
assert.ok(diff.includes("b.txt (new file)") && diff.includes("+new"));

assert.match(log.undo(), /removed b\.txt/);
await assert.rejects(access("b.txt"));

await writeFile("a.txt", "edited by user\n");
assert.match(log.undo(), /Cannot undo/);
await writeFile("a.txt", "one\nTWO\n");
assert.match(log.undo(), /reverted edit/);
assert.equal(await readFile("a.txt", "utf8"), "one\ntwo\n");
assert.equal(log.undo(), "Nothing to undo.");

console.log("All change log tests passed!");
