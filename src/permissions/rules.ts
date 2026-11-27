import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";

import { isSensitivePath } from "../security/paths";
import { forgeHome } from "./trust";

export type RuleDecision = "allow" | "ask" | "deny";

export type RuleMatch = {
  decision: RuleDecision;
  // Human-readable origin, e.g. `deny Bash(sudo:*)` or `built-in: sudo`.
  rule: string;
};

type RuleSet = { allow: string[]; ask: string[]; deny: string[] };

// What a tool call looks like to the rule engine.
export type Subject = {
  kind: string;
  target: string;
  argv?: string[];
};

const EDIT_TOOLS = new Set([
  "create_file",
  "edit_file",
  "multi_edit_file",
  "delete_file",
]);

export function subjectOf(
  tool: string,
  args: unknown,
  root: string
): Subject {
  const a = (args ?? {}) as Record<string, unknown>;

  if ((tool === "run_command" || tool === "bg_start") && typeof a.command === "string") {
    const command = a.command.trim();
    return { kind: "Bash", target: command, argv: splitWords(command) };
  }

  if (EDIT_TOOLS.has(tool) && typeof a.path === "string") {
    return { kind: "Edit", target: projectPath(a.path, root) };
  }

  if (tool === "read_file" && typeof a.path === "string") {
    return { kind: "Read", target: projectPath(a.path, root) };
  }

  if (tool === "web_fetch" && typeof a.url === "string") {
    try {
      return { kind: "WebFetch", target: `domain:${new URL(a.url).hostname}` };
    } catch {
      return { kind: "WebFetch", target: a.url };
    }
  }

  return { kind: tool, target: "" };
}

// Lenient tokenizer used only for matching (execution uses parseCommand).
function splitWords(command: string): string[] {
  return (command.match(/"[^"]*"|'[^']*'|\S+/g) ?? []).map((w) =>
    w.replace(/^["']|["']$/g, "")
  );
}

// Project-relative, forward-slash path; `../x` when it escapes the root.
function projectPath(path: string, root: string): string {
  const abs = isAbsolute(path) ? path : resolve(root, path);
  return relative(root, abs).split("\\").join("/") || ".";
}

function globToRegExp(glob: string): RegExp {
  let out = "";

  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];

    if (c === "*" && glob[i + 1] === "*") {
      out += ".*";
      i++;
      if (glob[i + 1] === "/") i++;
    } else if (c === "*") {
      out += "[^/]*";
    } else if (c === "?") {
      out += "[^/]";
    } else {
      out += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
    }
  }

  return new RegExp(`^${out}$`);
}

export function parseRule(
  rule: string
): { kind: string; pattern?: string } | null {
  const match = /^([A-Za-z_][\w]*)(?:\((.*)\))?$/.exec(rule.trim());

  return match ? { kind: match[1], pattern: match[2] } : null;
}

export function ruleMatches(rule: string, subject: Subject): boolean {
  const parsed = parseRule(rule);

  if (!parsed || parsed.kind !== subject.kind) return false;
  if (parsed.pattern === undefined || parsed.pattern === "*") return true;

  const { pattern } = parsed;

  if (subject.kind === "Bash") {
    if (pattern.endsWith(":*")) {
      const prefix = pattern.slice(0, -2).trim();
      return subject.target === prefix || subject.target.startsWith(prefix + " ");
    }

    return pattern.includes("*")
      ? new RegExp(
          "^" + pattern.split("*").map((p) => p.replace(/[.+^${}()|[\]\\?]/g, "\\$&")).join(".*") + "$"
        ).test(subject.target)
      : subject.target === pattern;
  }

  if (subject.kind === "Edit" || subject.kind === "Read") {
    const base = subject.target.split("/").pop() ?? "";
    const re = globToRegExp(pattern);

    // A slash-free pattern such as `.env*` matches in any directory.
    return pattern.includes("/") ? re.test(subject.target) : re.test(base);
  }

  return pattern.includes("*")
    ? globToRegExp(pattern).test(subject.target)
    : subject.target === pattern;
}

const RM_DANGEROUS = (arg: string, root: string): boolean => {
  if (arg === "/" || arg === "~" || arg.startsWith("~/") || arg === "*" || arg === "." || arg === ".." || arg.startsWith("$")) {
    return true;
  }

  const abs = isAbsolute(arg) ? arg : resolve(root, arg);
  const rel = relative(root, abs);

  return rel.startsWith("..") || isAbsolute(rel);
};

function flagsOf(argv: string[]): string {
  return argv
    .slice(1)
    .filter((a) => /^-[A-Za-z]+$/.test(a) || a.startsWith("--"))
    .join(" ");
}

function builtin(subject: Subject, root: string): RuleMatch | null {
  if (subject.kind === "Bash" && subject.argv) {
    const argv = subject.argv;
    const [program, first] = argv;
    const flags = flagsOf(argv);
    const operands = argv.slice(1).filter((a) => !a.startsWith("-"));

    if (["sudo", "su", "doas"].includes(program)) {
      return { decision: "deny", rule: `built-in: ${program} (privilege escalation)` };
    }

    if (["mkfs", "diskutil", "shutdown", "reboot"].includes(program)) {
      return { decision: "deny", rule: `built-in: ${program}` };
    }

    const recursive = /(^|\s)-[A-Za-z]*[rR]|--recursive/.test(flags);

    if (["rm", "chmod", "chown", "chgrp"].includes(program) && recursive) {
      const targets = program === "rm" ? operands : operands.slice(1);

      if (targets.some((t) => RM_DANGEROUS(t, root))) {
        return {
          decision: "deny",
          rule: `built-in: recursive ${program} on a path outside the project or a broad glob`,
        };
      }

      if (program === "rm") {
        return { decision: "ask", rule: "built-in: recursive rm" };
      }
    }

    if (program === "git") {
      if (first === "push") {
        return { decision: "ask", rule: "built-in: git push" };
      }

      if (
        (first === "reset" && argv.includes("--hard")) ||
        first === "clean" ||
        (first === "checkout" && argv.includes("--"))
      ) {
        return { decision: "ask", rule: `built-in: destructive git ${first}` };
      }
    }

    if (
      ["curl", "wget", "ssh", "scp", "rsync", "nc", "ncat"].includes(program) ||
      (program === "npm" && ["publish", "login", "adduser"].includes(first ?? "")) ||
      (program === "npm" && ["install", "i"].includes(first ?? "") && argv.some((a) => a === "-g" || a === "--global"))
    ) {
      return { decision: "ask", rule: `built-in: ${program} ${first ?? ""}`.trim() };
    }
  }

  if (subject.kind === "Edit") {
    const target = subject.target;

    if (target === ".." || target.startsWith("../")) {
      return { decision: "deny", rule: "built-in: edit outside the project" };
    }

    if (target === ".git" || target.startsWith(".git/")) {
      return { decision: "deny", rule: "built-in: .git internals (hooks can run code)" };
    }

    if (
      isSensitivePath(target) ||
      target.startsWith(".forge/") ||
      target.startsWith(".github/workflows/")
    ) {
      return { decision: "ask", rule: "built-in: sensitive file" };
    }
  }

  if (subject.kind === "Read") {
    const target = subject.target;

    if (target === ".." || target.startsWith("../")) {
      return { decision: "deny", rule: "built-in: read outside the project" };
    }
  }

  return null;
}

function readRules(file: string): Partial<RuleSet> {
  try {
    if (!existsSync(file)) return {};

    const json = JSON.parse(readFileSync(file, "utf8")) as {
      permissions?: Partial<RuleSet>;
    };
    const clean = (list: unknown): string[] =>
      Array.isArray(list)
        ? list.filter((r): r is string => typeof r === "string" && parseRule(r) !== null)
        : [];

    return {
      allow: clean(json.permissions?.allow),
      ask: clean(json.permissions?.ask),
      deny: clean(json.permissions?.deny),
    };
  } catch {
    return {};
  }
}

// User rules always apply. Project rules (.forge/settings.json) can only
// tighten things unless the project is trusted: an untrusted repo must not be
// able to grant itself permissions.
export function loadRules(root: string, trusted: boolean): RuleSet {
  const user = readRules(join(forgeHome(), "settings.json"));
  const project = readRules(join(root, ".forge", "settings.json"));

  return {
    allow: [...(user.allow ?? []), ...(trusted ? (project.allow ?? []) : [])],
    ask: [...(user.ask ?? []), ...(project.ask ?? [])],
    deny: [...(user.deny ?? []), ...(project.deny ?? [])],
  };
}

export function evaluateRules(
  subject: Subject,
  cwd: string,
  rulesRoot: string,
  trusted: boolean
): RuleMatch | null {
  const hard = builtin(subject, cwd);

  if (hard?.decision === "deny") return hard;

  const rules = loadRules(rulesRoot, trusted);

  for (const decision of ["deny", "ask", "allow"] as const) {
    const hit = rules[decision].find((rule) => ruleMatches(rule, subject));

    if (hit) return { decision, rule: `${decision} ${hit}` };
  }

  return hard;
}
