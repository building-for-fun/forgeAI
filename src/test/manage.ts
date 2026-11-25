import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, statSync, symlinkSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const home = mkdtempSync(join(tmpdir(), "forge-manage-"));
process.env.FORGE_HOME = home;

const { parseSource, findSkills, installSkill, listInstalled, removeSkill } = await import("../cli/skills-install");
const { parseServerArgs, addMcpServer, listMcpServers, removeMcpServer } = await import("../cli/mcp-manage");

// Source parsing.
assert.deepEqual(parseSource("anthropics/skills/skills/pdf@main"), {
  kind: "git", url: "https://github.com/anthropics/skills.git", ref: "main", subpath: "skills/pdf",
});
assert.deepEqual(parseSource("https://github.com/o/r/tree/dev/a/b"), {
  kind: "git", url: "https://github.com/o/r.git", ref: "dev", subpath: "a/b",
});
assert.equal(parseSource(home).kind, "local");
assert.throws(() => parseSource("not a source"));

// Skill discovery and install from a local source.
const src = join(home, "src");
for (const name of ["alpha", "beta"]) {
  mkdirSync(join(src, "skills", name), { recursive: true });
  writeFileSync(join(src, "skills", name, "SKILL.md"), `---\nname: ${name}\ndescription: ${name} skill\n---\nDo ${name}.`);
}
writeFileSync(join(src, "skills", "alpha", "helper.txt"), "extra");
symlinkSync("/etc/passwd", join(src, "skills", "alpha", "link"));

const found = findSkills(src);
assert.deepEqual(found.map((s) => s.name).sort(), ["alpha", "beta"]);

const target = join(home, "skills");
const dest = installSkill(found.find((s) => s.name === "alpha")!, target, false);
assert.ok(existsSync(join(dest, "helper.txt")));
assert.ok(!existsSync(join(dest, "link")), "symlinks are not copied");
assert.throws(() => installSkill(found[0], target, false), /already installed/);
installSkill(found.find((s) => s.name === "alpha")!, target, true);
assert.equal(listInstalled(target).length, 1);
assert.equal(removeSkill("alpha", target), true);
assert.throws(() => removeSkill("../x", target));

// MCP config editing.
const path = join(home, "mcp.json");
const stdio = parseServerArgs(["gh", "--env", "TOKEN=a=b", "--", "npx", "-y", "pkg"]);
assert.deepEqual(stdio.server, { command: "npx", args: ["-y", "pkg"], env: { TOKEN: "a=b" } });
assert.deepEqual(parseServerArgs(["web", "--url", "https://x.test/mcp"]).server, { url: "https://x.test/mcp" });
assert.equal(parseServerArgs(["--preset", "context7"]).name, "context7");
assert.throws(() => parseServerArgs(["--preset", "nope"]));
assert.throws(() => parseServerArgs(["x", "--url", "ftp://x"]));

addMcpServer(path, "gh", stdio.server!, false);
assert.throws(() => addMcpServer(path, "gh", stdio.server!, false), /already exists/);
assert.throws(() => addMcpServer(path, "bad name", stdio.server!, false));
assert.equal(statSync(path).mode & 0o777, 0o600);
assert.equal(listMcpServers(path).length, 1);
assert.equal(removeMcpServer(path, "gh"), true);
assert.deepEqual(JSON.parse(readFileSync(path, "utf8")), { mcpServers: {} });

console.log("manage: ok");
