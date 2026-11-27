import assert from "node:assert/strict";

import { PermissionManager, type ApprovalRequest } from "../permissions/manager";
import { ToolRegistry } from "../tools/registry";
import { runCommand } from "../tools/shell/run-command.tool";
import { lineColor } from "../tui/approval";

const requests: ApprovalRequest[] = [];
const answers: Array<boolean | { edit: string }> = [];

const registry = new ToolRegistry(
  new PermissionManager(async (request) => {
    requests.push(request);
    return answers.shift() ?? false;
  })
);
registry.register(runCommand);

// Edit then approve: the edited command runs, after a second review.
answers.push({ edit: "node -p 40+2" }, true);
const ok = await registry.execute("run_command", JSON.stringify({ command: "node -p 1" }));
assert.equal(ok.status, "success");
assert.match(ok.message, /42/);
assert.equal(requests.length, 2);
assert.equal(requests[0].editable, "node -p 1");
assert.match(requests[1].preview, /node -p 40\+2/);

// An edit into a blocked command is denied without another prompt.
requests.length = 0;
answers.push({ edit: "rm -rf /" });
const blocked = await registry.execute("run_command", JSON.stringify({ command: "node -p 1" }));
assert.notEqual(blocked.status, "success");
assert.equal(requests.length, 1);

// Declining the edited command runs nothing.
requests.length = 0;
answers.push({ edit: "node -p 7" }, false);
const declined = await registry.execute("run_command", JSON.stringify({ command: "node -p 1" }));
assert.equal(declined.status, "rejected");

// Diff lines are colored by kind.
const colors = new Set(["+x", "-x", "@@ -1 +1 @@", " x", "--- a/f"].map(lineColor));
assert.equal(colors.size, 5);

console.log("approval-edit ok");
