import { execFileSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";

import { parseFrontmatter } from "../extensions/frontmatter";
import { forgeHome, resolveProjectRoot } from "../permissions/trust";

const MAX_FILES = 200;
const MAX_BYTES = 2 * 1024 * 1024;
const MAX_SCAN_DEPTH = 4;
const SKIP = new Set([".git", "node_modules"]);
const SAFE_NAME = /^[a-z0-9][a-z0-9_-]{0,48}$/i;

export type SkillSource =
  | { kind: "local"; path: string }
  | { kind: "git"; url: string; ref?: string; subpath: string };

export type FoundSkill = { name: string; dir: string; description: string };

/**
 * Accepts a local path, `owner/repo[/sub/path][@ref]`, a GitHub URL
 * (including /tree/<ref>/<path>), or any other https/ssh git URL.
 */
export function parseSource(input: string): SkillSource {
  if (existsSync(input)) return { kind: "local", path: resolve(input) };

  const url = /^https:\/\/github\.com\/([^/]+)\/([^/#?]+?)(?:\.git)?(?:\/(?:tree|blob)\/([^/]+)(?:\/(.*))?)?\/?$/.exec(
    input
  );

  if (url) {
    const [, owner, repo, ref, sub = ""] = url;
    return {
      kind: "git",
      url: `https://github.com/${owner}/${repo}.git`,
      ref,
      subpath: sub.replace(/\/SKILL\.md$/, ""),
    };
  }

  if (/^(https:\/\/|git@|ssh:\/\/)/.test(input)) {
    return { kind: "git", url: input, subpath: "" };
  }

  const short = /^([\w.-]+)\/([\w.-]+)((?:\/[^@]+)?)(?:@(.+))?$/.exec(input);

  if (short) {
    const [, owner, repo, sub, ref] = short;
    return {
      kind: "git",
      url: `https://github.com/${owner}/${repo}.git`,
      ref,
      subpath: sub.replace(/^\//, ""),
    };
  }

  throw new Error(`Cannot understand skill source: ${input}`);
}

function inside(root: string, sub: string): string {
  const target = resolve(root, sub);

  if (target !== root && !target.startsWith(root + "/")) {
    throw new Error("Sub-path escapes the repository");
  }

  return target;
}

/** Fetch the source into a temp dir; returns the directory to scan. */
export function fetchSource(source: SkillSource): { dir: string; cleanup(): void } {
  if (source.kind === "local") {
    return { dir: source.path, cleanup() {} };
  }

  const tmp = mkdtempSync(join(tmpdir(), "forge-skill-"));
  const args = ["clone", "--depth", "1", "--quiet"];

  if (source.ref) args.push("--branch", source.ref);

  args.push("--", source.url, tmp);

  try {
    execFileSync("git", args, {
      stdio: ["ignore", "ignore", "pipe"],
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
      timeout: 120_000,
    });
  } catch (error) {
    rmSync(tmp, { recursive: true, force: true });
    const stderr = (error as { stderr?: Buffer }).stderr?.toString().trim();
    throw new Error(`git clone failed: ${stderr || String(error)}`);
  }

  return {
    dir: inside(tmp, source.subpath),
    cleanup: () => rmSync(tmp, { recursive: true, force: true }),
  };
}

function describe(dir: string): FoundSkill | null {
  const file = join(dir, "SKILL.md");

  if (!existsSync(file)) return null;

  const { data, body } = parseFrontmatter(readFileSync(file, "utf8"));
  const name = typeof data.name === "string" && data.name ? data.name : basename(dir);
  const description =
    (typeof data.description === "string" && data.description) ||
    body.split("\n")[0].slice(0, 100);

  return { name, dir, description };
}

/** Skill folders (those containing SKILL.md) at or below `root`. */
export function findSkills(root: string, depth = 0): FoundSkill[] {
  const here = describe(root);

  if (here) return [here];
  if (depth >= MAX_SCAN_DEPTH) return [];

  const found: FoundSkill[] = [];

  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (entry.isDirectory() && !entry.isSymbolicLink() && !SKIP.has(entry.name)) {
      found.push(...findSkills(join(root, entry.name), depth + 1));
    }
  }

  return found;
}

function copySkill(from: string, to: string): void {
  let files = 0;
  let bytes = 0;

  mkdirSync(to, { recursive: true });

  const walk = (dir: string, dest: string) => {
    for (const entry of readdirSync(dir)) {
      if (SKIP.has(entry)) continue;

      const src = join(dir, entry);
      const info = lstatSync(src);

      // Symlinks could point outside the skill; never copy them.
      if (info.isSymbolicLink()) continue;

      if (info.isDirectory()) {
        mkdirSync(join(dest, entry), { recursive: true });
        walk(src, join(dest, entry));
      } else if (info.isFile()) {
        files++;
        bytes += info.size;

        if (files > MAX_FILES || bytes > MAX_BYTES) {
          throw new Error("Skill is too large (limit 200 files / 2 MB)");
        }

        cpSync(src, join(dest, entry));
      }
    }
  };

  walk(from, to);
}

export function skillsDir(project: boolean): string {
  return project
    ? join(resolveProjectRoot(), ".forge", "skills")
    : join(forgeHome(), "skills");
}

export function installSkill(
  skill: FoundSkill,
  targetRoot: string,
  force: boolean
): string {
  const folder = SAFE_NAME.test(skill.name) ? skill.name : basename(skill.dir);

  if (!SAFE_NAME.test(folder)) {
    throw new Error(`Unsafe skill name: ${skill.name}`);
  }

  const dest = join(targetRoot, folder);

  if (existsSync(dest)) {
    if (!force) throw new Error(`${folder} is already installed (use --force)`);
    rmSync(dest, { recursive: true, force: true });
  }

  copySkill(skill.dir, dest);

  return dest;
}

export function listInstalled(targetRoot: string): FoundSkill[] {
  return existsSync(targetRoot)
    ? readdirSync(targetRoot)
        .map((entry) => join(targetRoot, entry))
        .filter((dir) => statSync(dir).isDirectory())
        .map((dir) => describe(dir))
        .filter((s): s is FoundSkill => s !== null)
    : [];
}

export function removeSkill(name: string, targetRoot: string): boolean {
  if (!SAFE_NAME.test(name)) throw new Error(`Invalid skill name: ${name}`);

  const dest = join(targetRoot, name);

  if (!existsSync(dest)) return false;

  rmSync(dest, { recursive: true, force: true });
  return true;
}

const SKILL_HELP = `Usage:
  forge skill add <source> [--skill <name>] [--all] [--project] [--force] [--list]
  forge skill list [--project]
  forge skill remove <name> [--project]

<source> is one of:
  owner/repo[/path][@ref]                  e.g. anthropics/skills/skills/pdf
  https://github.com/owner/repo/tree/<ref>/<path>
  any git URL, or a local directory

Skills install to ~/.forge/skills (or ./.forge/skills with --project, which
only loads in trusted projects). Skills are prompt text the model follows:
read them before installing from sources you do not trust.`;

export async function runSkillCommand(args: string[]): Promise<void> {
  const flags = new Set(args.filter((a) => a.startsWith("--") && a !== "--skill"));
  const skillIdx = args.indexOf("--skill");
  const only = skillIdx >= 0 ? args[skillIdx + 1] : undefined;
  const positional = args.filter((a, i) => !a.startsWith("--") && (skillIdx < 0 || i !== skillIdx + 1));
  const [command, target] = positional;
  const project = flags.has("--project");
  const root = skillsDir(project);

  if (command === "list") {
    const installed = listInstalled(root);
    console.log(
      installed.length
        ? installed.map((s) => `${s.name} - ${s.description.slice(0, 80)}`).join("\n")
        : `No skills in ${root}`
    );
    return;
  }

  if (command === "remove" && target) {
    console.log(removeSkill(target, root) ? `Removed ${target}` : `${target} not found in ${root}`);
    return;
  }

  if (command !== "add" || !target) {
    console.log(SKILL_HELP);
    process.exitCode = command ? 1 : 0;
    return;
  }

  const { dir, cleanup } = fetchSource(parseSource(target));

  try {
    const found = findSkills(dir);

    if (!found.length) throw new Error("No SKILL.md found in that source");

    if (flags.has("--list")) {
      console.log(found.map((s) => `${s.name} - ${s.description.slice(0, 80)}`).join("\n"));
      return;
    }

    let chosen = found;

    if (only) {
      chosen = found.filter((s) => s.name === only || basename(s.dir) === only);
      if (!chosen.length) throw new Error(`No skill named "${only}". Found: ${found.map((s) => s.name).join(", ")}`);
    } else if (found.length > 1 && !flags.has("--all")) {
      console.log(
        `Found ${found.length} skills:\n` +
          found.map((s) => `  ${s.name} - ${s.description.slice(0, 70)}`).join("\n") +
          "\n\nPick one with --skill <name>, or install everything with --all."
      );
      process.exitCode = 1;
      return;
    }

    for (const skill of chosen) {
      const dest = installSkill(skill, root, flags.has("--force"));
      console.log(`Installed ${skill.name} -> ${dest}`);
    }

    if (project) console.log("Project skills load only after you /trust this project.");
  } finally {
    cleanup();
  }
}
