import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const home = mkdtempSync(join(tmpdir(), "forge-pass-home-"));
process.env.FORGE_HOME = home;
process.env.FORGE_AUDIT = "1";
process.chdir(mkdtempSync(join(tmpdir(), "forge-pass-proj-")));

const { runUserShell, shellContext } = await import("../shell-passthrough");

const ok = await runUserShell("node -p 6*7");
assert.equal(ok.ok, true);
assert.match(ok.output, /42/);

// Guardrails still apply to commands the user types.
const blocked = await runUserShell("rm -rf /");
assert.equal(blocked.ok, false);
assert.match(blocked.output, /Blocked by permission rule/);

// No shell operators; no empty command.
assert.equal((await runUserShell("echo hi && echo there")).ok, false);
assert.equal((await runUserShell("  ")).ok, false);

// The model gets a bounded, labelled transcript.
const ctx = shellContext({ ok: true, command: "big", output: "x".repeat(5000) });
assert.match(ctx, /The user ran `big` \(ok\)/);
assert.ok(ctx.length < 2200);

// Both runs are audited.
const log = readFileSync(join(home, "audit", readdirSync(join(home, "audit"))[0]), "utf8");
assert.match(log, /"via":"user-shell"/);
assert.match(log, /"decision":"denied"/);

console.log("shell-passthrough ok");
