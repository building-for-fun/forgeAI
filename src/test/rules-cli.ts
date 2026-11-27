import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const home = mkdtempSync(join(tmpdir(), "forge-rules-home-"));
const proj = mkdtempSync(join(tmpdir(), "forge-rules-proj-"));
process.env.FORGE_HOME = home;
process.chdir(proj);

const { addRule, removeRule, checkCall, describeRules } = await import("../permissions/rules-cli");
const settings = join(home, "settings.json");
const saved = () => JSON.parse(readFileSync(settings, "utf8"));

// Existing unrelated settings survive edits.
writeFileSync(settings, JSON.stringify({ theme: "dark" }));

assert.match(addRule("deny", "Edit(migrations/**)", "user", proj), /Added deny/);
assert.match(addRule("deny", "Edit(migrations/**)", "user", proj), /Already present/);
assert.deepEqual(saved().permissions.deny, ["Edit(migrations/**)"]);
assert.equal(saved().theme, "dark");

assert.throws(() => addRule("allow", "not a rule!", "user", proj), /Invalid rule/);
assert.throws(() => addRule("maybe" as never, "Bash(ls)", "user", proj), /Decision must be/);
assert.match(addRule("allow", "Edit(migrations/**)", "user", proj), /deny > ask > allow/);

// Project scope writes to .forge/settings.json under the project root.
addRule("ask", "Bash(make:*)", "project", proj);
assert.deepEqual(JSON.parse(readFileSync(join(proj, ".forge", "settings.json"), "utf8")).permissions.ask, ["Bash(make:*)"]);

// check explains the outcome.
assert.match(checkCall("edit", "migrations/1.sql"), /BLOCKED/);
assert.match(checkCall("bash", "sudo ls"), /BLOCKED.*built-in/);
assert.match(checkCall("bash", "make all"), /ALWAYS ASKS/);
assert.match(checkCall("bash", "ls"), /no rule matches/);
assert.throws(() => checkCall("nope", "x"), /Kind must be/);

assert.match(describeRules(proj, true), /deny  Edit\(migrations\/\*\*\)/);

// Removal.
assert.match(removeRule("Edit(migrations/**)", "user", proj), /Removed/);
assert.deepEqual(saved().permissions.deny, []);
assert.deepEqual(saved().permissions.allow, []);
assert.match(removeRule("Edit(migrations/**)", "user", proj), /No user rule/);

console.log("rules-cli: ok");
