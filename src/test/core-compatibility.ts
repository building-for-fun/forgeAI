import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const home = mkdtempSync(join(tmpdir(), "forge-core-compatibility-"));
const root = "/workspace/forge-compat";

process.env.FORGE_HOME = home;

try {
  const sessionFixture = readFileSync(
    new URL("./fixtures/session-v0.7.0.json", import.meta.url),
    "utf8"
  );
  const trustFixture = readFileSync(
    new URL("./fixtures/trust-v0.7.0.json", import.meta.url),
    "utf8"
  );

  const key = createHash("sha256").update(root).digest("hex").slice(0, 16);
  const sessionDirectory = join(home, "sessions", key);
  mkdirSync(sessionDirectory, { recursive: true });
  writeFileSync(join(sessionDirectory, "legacy-session.json"), sessionFixture, { mode: 0o600 });
  writeFileSync(join(home, "trust.json"), trustFixture, { mode: 0o600 });

  const [{ findSessionById, listSessions }, { ProjectTrust }] = await Promise.all([
    import("../session/store"),
    import("../permissions/trust"),
  ]);

  const sessions = listSessions(root);
  assert.equal(sessions.length, 1);
  assert.equal(sessions[0].id, "legacy-session");
  assert.equal(sessions[0].root, root);
  assert.equal(sessions[0].profile, "code");
  assert.equal(sessions[0].mode, "build");
  assert.equal(sessions[0].plan, null);
  assert.equal(sessions[0].turns[0][0].content, "hello from the pre-Core session");
  assert.equal(findSessionById(root, "legacy-session")?.title, "Legacy v0.7.0 conversation");

  const trust = new ProjectTrust(root);
  assert.equal(trust.isTrusted(), true);
  assert.deepEqual(trust.grants().sort(), ["edit_file", "run_command"]);
  assert.equal(trust.hasGrant("run_command"), true);

  console.log("core-compatibility: ok");
} finally {
  rmSync(home, { recursive: true, force: true });
}
