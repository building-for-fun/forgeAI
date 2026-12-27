import assert from "node:assert/strict";
import { createAgentSession } from "../agent";
import { profileAllowsTool, resolveProfile } from "../profiles";
import { parseArgs, UsageError } from "../headless";

assert.equal(resolveProfile(undefined), "code");
assert.equal(resolveProfile("general"), "general");
assert.throws(() => resolveProfile("unknown"), /Unknown profile/);
assert.equal(profileAllowsTool("code", "git_status"), true);
assert.equal(profileAllowsTool("general", "mcp__media__inspect"), true);
for (const name of ["run_command", "git_status", "run_agent", "run_writers", "diagnostics"]) {
  assert.equal(profileAllowsTool("general", name), false);
}
assert.equal(parseArgs(["--profile", "general", "-p", "hello"]).profile, "general");
assert.equal(parseArgs(["-p", "hello", "--profile=code"]).profile, "code");
assert.throws(() => parseArgs(["--profile", "bad"]), UsageError);
assert.throws(() => parseArgs(["--profile"]), UsageError);

const code = createAgentSession({ profile: "code" });
assert.ok(code.getToolNames().includes("git_status"));
const general = createAgentSession({ profile: "general" });
assert.equal(general.getProfile(), "general");
assert.ok(general.getToolNames().includes("read_file"));
assert.ok(general.getToolNames().includes("create_file"));
assert.ok(!general.getToolNames().includes("run_command"));
general.setMode("plan");
assert.ok(general.getToolNames().includes("read_file"));
assert.ok(!general.getToolNames().includes("create_file"));
const limited = createAgentSession({
  profile: "general",
  allowedTools: ["read_file", "git_status"],
});
assert.deepEqual(limited.getToolNames(), ["read_file"]);
console.log("profiles: ok");
