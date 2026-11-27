import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const home = mkdtempSync(join(tmpdir(), "forge-doctor-home-"));
const proj = mkdtempSync(join(tmpdir(), "forge-doctor-proj-"));
process.env.FORGE_HOME = home;
process.chdir(proj);

const { configChecks, formatDoctor, jsonProblem, nodeChecks, onPath, toolChecks } = await import("../doctor");

// Node
assert.equal(nodeChecks("20.1.0", false)[0].level, "fail");
assert.equal(nodeChecks("22.4.0", false)[0].level, "ok");
assert.equal(nodeChecks("22.4.0", false)[1].level, "warn");
assert.equal(nodeChecks("26.0.0", true)[1].level, "ok");

// Tools: git is required, others optional.
const tools = toolChecks((p) => p === "gh");
assert.equal(tools.find((c) => c.name === "git")?.level, "fail");
assert.equal(tools.find((c) => c.name === "gh")?.level, "ok");
assert.equal(tools.find((c) => c.name === "graphify")?.level, "warn");
assert.ok(onPath("node"));
assert.ok(!onPath("definitely-not-a-program"));

// Config: corrupt JSON fails, invalid permission rules warn.
assert.equal(configChecks(home, proj)[0].level, "ok");
writeFileSync(join(home, "settings.json"), "{oops");
assert.match(jsonProblem(join(home, "settings.json")) ?? "", /JSON/);
assert.ok(configChecks(home, proj).some((c) => c.level === "fail"));

writeFileSync(join(home, "settings.json"), JSON.stringify({ permissions: { allow: ["Bash(npm test:*)", "not a rule!"] } }));
const warnings = configChecks(home, proj).filter((c) => c.level === "warn");
assert.equal(warnings.length, 1);
assert.match(warnings[0].detail, /not a rule!/);

// Formatting groups checks and summarises.
const text = formatDoctor([
  { group: "A", name: "x", level: "ok", detail: "fine" },
  { group: "B", name: "y", level: "fail", detail: "broken", fix: "do this" },
]);
assert.match(text, /✓ x: fine/);
assert.match(text, /✗ y: broken\n\s+→ do this/);
assert.match(text, /1 problem\(s\)/);

mkdirSync(join(proj, ".forge"));
console.log("doctor: ok");
