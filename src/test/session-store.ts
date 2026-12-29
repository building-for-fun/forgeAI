import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.FORGE_HOME = mkdtempSync(join(tmpdir(), "forge-home-"));

const { findSessionById, listSessions, saveSession } = await import("../session/store");
const { AgentSession } = await import("../session/agent-session");

const turns = Array.from({ length: 5 }, (_, i) => [
  { role: "user" as const, content: `question ${i}` },
  { role: "assistant" as const, content: `answer ${i} ` + "x".repeat(500) },
]);

saveSession({ id: "a1", root: "/repo/a", title: "t", updatedAt: "2026-01-01T00:00:00Z", mode: "build", plan: null, turns });
saveSession({ id: "b1", root: "/repo/b", title: "t", updatedAt: "2026-01-02T00:00:00Z", mode: "build", plan: null, turns });
saveSession({ id: "a2", root: "/repo/a", title: "t", updatedAt: "2026-01-03T00:00:00Z", mode: "plan", plan: "p", turns });

assert.deepEqual(listSessions("/repo/a").map((s) => s.id), ["a2", "a1"]);
assert.deepEqual(listSessions("/repo/b").map((s) => s.id), ["b1"]);
assert.deepEqual(listSessions("/repo/none"), []);

saveSession({ id: "g1", root: "/repo/a", title: "general", updatedAt: "2026-01-04T00:00:00Z", profile: "general", mode: "build", plan: null, turns });
assert.deepEqual(listSessions("/repo/a", "code").map((s) => s.id), ["a2", "a1"]);
assert.deepEqual(listSessions("/repo/a", "general").map((s) => s.id), ["g1"]);
assert.deepEqual(listSessions("/repo/b", "general"), []);
assert.equal(findSessionById("/repo/a", "g1")?.profile, "general");
assert.equal(findSessionById("/repo/a", "a1")?.profile, undefined);
assert.equal(findSessionById("/repo/b", "g1"), undefined);

const session = new AgentSession("sys");
assert.equal(session.compact(), null);
session.loadState(turns, "plan text");
assert.equal(session.getPlan(), "plan text");
assert.equal(session.getTurnCount(), 5);

const result = session.compact(2)!;
assert.equal(session.getTurnCount(), 3);
assert.ok(result.after < result.before);
const exported = session.exportTurns();
assert.ok(JSON.stringify(exported[0]).includes("question 0"));
assert.ok(JSON.stringify(exported[2]).includes("answer 4"));

console.log("All session store tests passed!");
