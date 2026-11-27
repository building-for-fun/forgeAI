import assert from "node:assert/strict";

import { formatLocation, formatSafety, gitInfo, parseGitStatus, shortPath } from "../tui/status";

assert.deepEqual(parseGitStatus("## main...origin/main [ahead 1]\n M a.ts\n?? b.ts\n"), {
  branch: "main",
  changed: 2,
});
assert.deepEqual(parseGitStatus("## No commits yet on dev\n"), { branch: "dev", changed: 0 });
assert.equal(parseGitStatus("## HEAD (no branch)\n")?.branch, "detached");
assert.equal(parseGitStatus(""), null);

assert.equal(shortPath("/home/u/proj", "/home/u"), "~/proj");
assert.equal(shortPath("/homework", "/home"), "/homework");
assert.equal(formatLocation("/x", { branch: "main", changed: 3 }), "/x  ⎇ main ±3");
assert.equal(formatLocation("/x", { branch: "main", changed: 0 }), "/x  ⎇ main");
assert.equal(formatLocation("/x", null), "/x");

assert.equal(formatSafety({ trusted: true, yolo: false, sandbox: true }), "trusted · sandboxed");
assert.equal(formatSafety({ trusted: false, yolo: false, sandbox: false }), "untrusted · unsandboxed");
assert.equal(formatSafety({ trusted: true, yolo: true, sandbox: true }), "YOLO · sandboxed");

// Outside a repository there is simply no branch.
assert.equal(await gitInfo("/"), null);

console.log("status ok");
