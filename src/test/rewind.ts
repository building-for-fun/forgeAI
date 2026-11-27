import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { ChangeLog } from "../session/changes";
import { Checkpoints } from "../session/checkpoints";
import { AgentSession } from "../session/agent-session";

process.chdir(mkdtempSync(join(tmpdir(), "forge-rewind-")));

const log = new ChangeLog();
const cps = new Checkpoints();

// Simulates one edit tool call the way the registry does.
const change = (path: string, content: string | null): void => {
  const snap = log.begin(path)!;
  if (content === null) {
    unlinkSync(path);
  } else {
    writeFileSync(path, content);
  }
  log.commit(snap);
};

writeFileSync("a.txt", "v0\n");

// Prompt 1 creates b.txt and edits a.txt; prompt 2 edits a.txt again; prompt 3 creates c.txt.
cps.record("first prompt", 0, log.mark());
change("a.txt", "v1\n");
change("b.txt", "new\n");
cps.record("second prompt", 1, log.mark());
change("a.txt", "v2\n");
cps.record("third prompt", 2, log.mark());
change("c.txt", "c\n");

assert.deepEqual(cps.filesSince(2, log), ["a.txt", "c.txt"]);
assert.deepEqual(cps.filesSince(1, log), ["a.txt", "b.txt", "c.txt"]);

// Rewind to before the third prompt: only c.txt goes away.
assert.match(log.undoTo(cps.get(3)!.mark), /Restored 1 file\(s\): c\.txt/);
assert.equal(existsSync("c.txt"), false);
assert.equal(readFileSync("a.txt", "utf8"), "v2\n");

// Rewind to before the second prompt: a.txt returns to v1.
log.undoTo(cps.get(2)!.mark);
assert.equal(readFileSync("a.txt", "utf8"), "v1\n");
assert.equal(existsSync("b.txt"), true);

// A later mark than the log is a no-op.
assert.match(log.undoTo(99), /No file changes|Restored/);

// Conflict: a file edited outside Forge stops the rewind, earlier changes stay.
writeFileSync("a.txt", "edited by user\n");
const msg = log.undoTo(0);
assert.match(msg, /stopped|Cannot undo/);
assert.equal(readFileSync("a.txt", "utf8"), "edited by user\n");

// Full rewind to the start restores the original state.
const log2 = new ChangeLog();
writeFileSync("z.txt", "orig\n");
const m = log2.mark();
let snap = log2.begin("z.txt")!; writeFileSync("z.txt", "1\n"); log2.commit(snap);
snap = log2.begin("y.txt")!; writeFileSync("y.txt", "y\n"); log2.commit(snap);
log2.undoTo(m);
assert.equal(readFileSync("z.txt", "utf8"), "orig\n");
assert.equal(existsSync("y.txt"), false);

// Checkpoint bookkeeping.
cps.detachConversation();
assert.ok(cps.list().every((c) => c.turnIndex === null));
cps.dropFrom(2);
assert.equal(cps.list().length, 1);

// Session truncation keeps earlier turns.
const session = new AgentSession("sys");
session.loadState([[{ role: "user", content: "a" }], [{ role: "user", content: "b" }], [{ role: "user", content: "c" }]], null);
session.truncateTurns(1);
assert.equal(session.getTurnCount(), 1);
session.truncateTurns(10);
assert.equal(session.getTurnCount(), 1);

console.log("rewind: ok");
