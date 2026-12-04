import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";

import { forgeHome } from "../permissions/trust";
import { projectTrust } from "../permissions/trust";
import { asList, asString, parseFrontmatter } from "./frontmatter";

export type Skill = {
  name: string;
  description: string;
  body: string;
  source: string;
};

export type CustomAgent = {
  name: string;
  description: string;
  prompt: string;
  tools: string[];
  model?: string;
  source: string;
};

// Project folders are also read for Claude Code / OpenCode layouts.
const PROJECT_SKILL_DIRS = [".forge/skills", ".claude/skills", ".opencode/skills", ".opencode/skill"];
const PROJECT_AGENT_DIRS = [".forge/agents", ".claude/agents", ".opencode/agents", ".opencode/agent"];

const PROJECT_COMMAND_DIRS = [".forge/commands", ".claude/commands", ".opencode/command", ".opencode/commands"];

const MAX_BODY_CHARS = 6_000;

function safeName(name: string): boolean {
  return /^[a-z0-9][a-z0-9_-]{0,48}$/i.test(name);
}

function readText(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

function dirs(root: string, rels: string[], global: string): { dir: string; label: string }[] {
  return [
    ...rels.map((r) => ({ dir: join(root, r), label: r })),
    { dir: global, label: `~/.forge/${basename(global)}` },
  ];
}

export function loadSkills(
  root = process.cwd(),
  trusted = projectTrust().isTrusted()
): Skill[] {
  const found = new Map<string, Skill>();
  const places = dirs(root, PROJECT_SKILL_DIRS, join(forgeHome(), "skills"))
    // Repo-supplied prompts are only used in trusted projects.
    .filter((p) => trusted || p.label.startsWith("~"));

  for (const { dir, label } of places) {
    if (!existsSync(dir)) continue;

    for (const entry of readdirSync(dir)) {
      const file = join(dir, entry, "SKILL.md");
      const text = statSync(join(dir, entry)).isDirectory() ? readText(file) : null;
      if (!text) continue;

      const { data, body } = parseFrontmatter(text);
      const name = asString(data.name) || entry;

      if (!safeName(name) || !body || found.has(name)) continue;

      found.set(name, {
        name,
        description: asString(data.description) || body.split("\n")[0].slice(0, 100),
        body: body.slice(0, MAX_BODY_CHARS),
        source: `${label}/${entry}`,
      });
    }
  }

  return [...found.values()];
}

export function loadAgents(
  root = process.cwd(),
  trusted = projectTrust().isTrusted()
): CustomAgent[] {
  const found = new Map<string, CustomAgent>();
  const places = dirs(root, PROJECT_AGENT_DIRS, join(forgeHome(), "agents"))
    .filter((p) => trusted || p.label.startsWith("~"));

  for (const { dir, label } of places) {
    if (!existsSync(dir)) continue;

    for (const entry of readdirSync(dir)) {
      if (!entry.endsWith(".md")) continue;

      const text = readText(join(dir, entry));
      if (!text) continue;

      const { data, body } = parseFrontmatter(text);
      const name = asString(data.name) || entry.replace(/\.md$/, "");

      if (!safeName(name) || !body || found.has(name)) continue;

      found.set(name, {
        name,
        description: asString(data.description) || "Custom agent",
        prompt: body.slice(0, MAX_BODY_CHARS),
        tools: asList(data.tools),
        model: asString(data.model) || undefined,
        source: `${label}/${entry}`,
      });
    }
  }

  return [...found.values()];
}

// Claude Code / OpenCode tool names map onto Forge's tools.
const TOOL_ALIASES: Record<string, string[]> = {
  read: ["read_file", "list_files", "glob_files", "search_files"],
  grep: ["search_files"],
  glob: ["glob_files"],
  ls: ["list_files"],
  edit: ["edit_file", "multi_edit_file"],
  write: ["create_file", "edit_file", "multi_edit_file"],
  bash: ["run_command", "bg_start", "bg_output", "bg_stop"],
  webfetch: ["web_fetch"],
  git: ["git_status", "git_diff", "git_log"],
  diagnostics: ["diagnostics"],
  lsp: ["lsp"],
  gh: ["gh_view"],
  "git-write": ["git_commit", "git_branch", "git_push", "gh_pr_create"],
};

export const READ_ONLY_AGENT_TOOLS = [
  "read_file",
  "list_files",
  "glob_files",
  "search_files",
  "git_status",
  "git_diff",
  "git_log",
  "diagnostics",
  "lsp",
];

// Subagents never get run_agent (no recursion) or update_todos.
const BLOCKED = new Set(["run_agent", "run_agents", "run_writers", "update_todos", "use_skill"]);

export function resolveAgentTools(requested: string[], known: string[]): string[] {
  if (requested.length === 0) {
    return READ_ONLY_AGENT_TOOLS.filter((t) => known.includes(t));
  }

  const tools = new Set<string>();

  for (const raw of requested) {
    const key = raw.toLowerCase();
    for (const t of TOOL_ALIASES[key] ?? [key]) {
      if (known.includes(t) && !BLOCKED.has(t)) tools.add(t);
    }
  }

  return [...tools];
}

export function describeExtensions(): string {
  const skills = loadSkills().slice(0, 10);
  const agents = loadAgents().slice(0, 10);
  let text =
    "\nTo research several independent parts of the codebase at once, call " +
    "run_agents (read-only, parallel). To make independent edits in parallel " +
    "(different files, clean git tree), call run_writers.\n";

  if (skills.length) {
    text +=
      "\nSkills (call use_skill with the name to load full instructions when relevant):\n" +
      skills.map((s) => `- ${s.name}: ${s.description.slice(0, 100)}`).join("\n") +
      "\n";
  }

  if (agents.length) {
    text +=
      "\nCustom agents (delegate a self-contained task with run_agent; use run_agents to research several things in parallel):\n" +
      agents.map((a) => `- ${a.name}: ${a.description.slice(0, 100)}`).join("\n") +
      "\n";
  }

  return text;
}

export type CustomCommand = {
  name: string;
  description: string;
  template: string;
  source: string;
};

export function loadCommands(
  root = process.cwd(),
  trusted = projectTrust().isTrusted()
): CustomCommand[] {
  const found = new Map<string, CustomCommand>();
  const places = dirs(root, PROJECT_COMMAND_DIRS, join(forgeHome(), "commands"))
    .filter((p) => trusted || p.label.startsWith("~"));

  for (const { dir, label } of places) {
    if (!existsSync(dir)) continue;

    for (const entry of readdirSync(dir)) {
      if (!entry.endsWith(".md")) continue;

      const text = readText(join(dir, entry));
      if (!text) continue;

      const { data, body } = parseFrontmatter(text);
      const name = entry.replace(/\.md$/, "");

      if (!safeName(name) || !body || found.has(name)) continue;

      found.set(name, {
        name,
        description:
          asString(data.description) || body.split("\n")[0].slice(0, 80),
        template: body.slice(0, MAX_BODY_CHARS),
        source: `${label}/${entry}`,
      });
    }
  }

  return [...found.values()];
}

/**
 * Expands `/name args` using a custom command template. `$ARGUMENTS` is
 * the full argument string and `$1`, `$2`... are positional; without a
 * placeholder the arguments are appended. Returns null if no match.
 */
export function expandCommand(
  input: string,
  commands: CustomCommand[] = loadCommands()
): string | null {
  const match = /^\/([A-Za-z0-9_-]+)(?:\s+([\s\S]*))?$/.exec(input.trim());
  const command = match && commands.find((c) => c.name === match[1]);

  if (!match || !command) return null;

  const args = (match[2] ?? "").trim();
  const words = args.split(/\s+/).filter(Boolean);
  const hasPlaceholder = /\$ARGUMENTS|\$\d/.test(command.template);

  const text = command.template
    .replace(/\$ARGUMENTS/g, args)
    .replace(/\$(\d)/g, (_, n: string) => words[Number(n) - 1] ?? "");

  return hasPlaceholder || !args ? text : `${text}\n\n${args}`;
}
