import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.FORGE_HOME = mkdtempSync(join(tmpdir(), "forge-ext-home-"));

const { parseFrontmatter } = await import("../extensions/frontmatter");
const { loadAgents, loadSkills, resolveAgentTools } = await import("../extensions/registry");

const fm = parseFrontmatter("---\nname: x\ntools:\n  - read\n  - bash\nmodel: \"m:1\"\n---\nBody here");
assert.deepEqual(fm.data.tools, ["read", "bash"]);
assert.equal(fm.data.model, "m:1");
assert.equal(fm.body, "Body here");
assert.deepEqual(parseFrontmatter("---\ntools: [a, b]\n---\nx").data.tools, ["a", "b"]);
assert.equal(parseFrontmatter("no frontmatter").body, "no frontmatter");

const root = mkdtempSync(join(tmpdir(), "forge-ext-proj-"));
mkdirSync(join(root, ".claude/skills/review"), { recursive: true });
writeFileSync(join(root, ".claude/skills/review/SKILL.md"), "---\nname: review\ndescription: Review code\n---\nCheck tests.");
mkdirSync(join(root, ".forge/agents"), { recursive: true });
writeFileSync(join(root, ".forge/agents/explorer.md"), "---\ndescription: Explore\ntools: read, grep\n---\nYou explore.");
writeFileSync(join(root, ".forge/agents/bad name.md"), "---\n---\nnope");

assert.deepEqual(loadSkills(root, true).map((s) => s.name), ["review"]);
assert.deepEqual(loadAgents(root, true).map((a) => a.name), ["explorer"]);
// Repo-supplied extensions are ignored until the project is trusted.
assert.deepEqual(loadSkills(root, false), []);
assert.deepEqual(loadAgents(root, false), []);

const known = ["read_file", "list_files", "search_files", "edit_file", "run_agent", "run_command"];
assert.deepEqual(resolveAgentTools(["read", "grep"], known).sort(), ["list_files", "read_file", "search_files"]);
assert.ok(!resolveAgentTools(["run_agent"], known).includes("run_agent"));
assert.ok(!resolveAgentTools([], known).includes("edit_file"));

console.log("All extension tests passed!");
