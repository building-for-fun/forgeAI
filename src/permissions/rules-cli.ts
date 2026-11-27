import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import {
  evaluateRules,
  loadRules,
  parseRule,
  subjectOf,
  type RuleDecision,
} from "./rules";
import { forgeHome, projectTrust } from "./trust";

export type RuleScope = "user" | "project";

const DECISIONS: RuleDecision[] = ["deny", "ask", "allow"];

export const BUILTIN_SUMMARY = [
  "deny  sudo/su/doas, mkfs/shutdown/reboot",
  "deny  recursive rm/chmod/chown on /, ~, *, ., .. or outside the project",
  "deny  edits/reads outside the project; edits to .git/",
  "ask   git push, git reset --hard, git clean, git checkout --, recursive rm",
  "ask   curl/wget/ssh/scp/rsync/nc, npm publish/login/install -g",
  "ask   edits to sensitive files, .forge/, .github/workflows/",
];

const fileFor = (scope: RuleScope, root: string): string =>
  scope === "user"
    ? join(forgeHome(), "settings.json")
    : join(root, ".forge", "settings.json");

type SettingsFile = { permissions?: Partial<Record<RuleDecision, string[]>> } & Record<string, unknown>;

function read(file: string): SettingsFile {
  if (!existsSync(file)) return {};

  try {
    return JSON.parse(readFileSync(file, "utf8")) as SettingsFile;
  } catch {
    throw new Error(`${file} is not valid JSON; fix it first (see: forge doctor)`);
  }
}

function write(file: string, data: SettingsFile): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
}

export function addRule(
  decision: RuleDecision,
  rule: string,
  scope: RuleScope,
  root = projectTrust().root
): string {
  if (!DECISIONS.includes(decision)) {
    throw new Error(`Decision must be one of: ${DECISIONS.join(", ")}`);
  }

  if (!parseRule(rule)) {
    throw new Error(`Invalid rule "${rule}". Use Kind(pattern), e.g. Bash(npm test:*) or Edit(src/**)`);
  }

  const file = fileFor(scope, root);
  const data = read(file);
  const permissions = (data.permissions ??= {});
  const list = (permissions[decision] ??= []);

  if (list.includes(rule)) return `Already present: ${decision} ${rule} (${scope})`;

  list.push(rule);
  write(file, data);

  const clash = DECISIONS.filter((d) => d !== decision && permissions[d]?.includes(rule));
  const note = clash.length ? ` Note: also listed under ${clash.join(", ")}; deny > ask > allow applies.` : "";

  return `Added ${decision} ${rule} (${scope}: ${file}).${note}`;
}

export function removeRule(
  rule: string,
  scope: RuleScope,
  root = projectTrust().root
): string {
  const file = fileFor(scope, root);
  const data = read(file);
  let removed = 0;

  for (const decision of DECISIONS) {
    const list = data.permissions?.[decision];

    if (list?.includes(rule)) {
      data.permissions![decision] = list.filter((r) => r !== rule);
      removed++;
    }
  }

  if (!removed) return `No ${scope} rule "${rule}" found`;

  write(file, data);

  return `Removed ${rule} (${scope}: ${file})`;
}

function section(title: string, file: string, scope: RuleScope, root: string, trusted: boolean): string[] {
  const lines = [`${title}  ${file}`];

  if (!existsSync(file)) return [...lines, "  (none)"];

  const permissions = read(file).permissions ?? {};
  let count = 0;

  for (const decision of DECISIONS) {
    for (const rule of permissions[decision] ?? []) {
      const ignored = scope === "project" && decision === "allow" && !trusted;
      const invalid = !parseRule(rule);

      lines.push(`  ${decision.padEnd(5)} ${rule}${ignored ? "   (ignored: project not trusted)" : ""}${invalid ? "   (invalid, ignored)" : ""}`);
      count++;
    }
  }

  return count ? lines : [...lines, "  (none)"];
}

export function describeRules(root = projectTrust().root, trusted = projectTrust().isTrusted()): string {
  const active = loadRules(root, trusted);

  return [
    "BUILT-IN (cannot be removed; deny always wins)",
    ...BUILTIN_SUMMARY.map((l) => `  ${l}`),
    "",
    ...section("USER", fileFor("user", root), "user", root, trusted),
    "",
    ...section("PROJECT", fileFor("project", root), "project", root, trusted),
    "",
    `Order: deny > ask > allow. ${active.allow.length} allow, ${active.ask.length} ask, ${active.deny.length} deny rule(s) active.`,
  ].join("\n");
}

const CHECK_TOOLS: Record<string, [string, (target: string) => object]> = {
  bash: ["run_command", (command) => ({ command })],
  edit: ["edit_file", (path) => ({ path })],
  read: ["read_file", (path) => ({ path })],
  web: ["web_fetch", (url) => ({ url })],
};

// What would happen to this call? e.g. check("bash", "git push origin main")
export function checkCall(kind: string, target: string): string {
  const entry = CHECK_TOOLS[kind.toLowerCase()];

  if (!entry) throw new Error(`Kind must be one of: ${Object.keys(CHECK_TOOLS).join(", ")}`);
  if (!target.trim()) throw new Error("Give a command, path or URL to check");

  const trust = projectTrust();
  const subject = subjectOf(entry[0], entry[1](target), process.cwd());
  const match = evaluateRules(subject, process.cwd(), trust.root, trust.isTrusted());

  if (!match) return `${kind} ${target}\n  → no rule matches: normal approval flow (asks unless trusted auto-approve / yolo / a grant applies)`;

  const verdict = { deny: "BLOCKED", ask: "ALWAYS ASKS (even under /yolo)", allow: "allowed without asking" }[match.decision];

  return `${kind} ${target}\n  → ${verdict}  [${match.rule}]`;
}

// forge rules [add <allow|ask|deny> <rule> [--project] | rm <rule> [--project] | check <bash|edit|read|web> <target>]
export function runRulesCommand(args: string[]): void {
  const [sub, ...rest] = args;
  const scope: RuleScope = rest.includes("--project") ? "project" : "user";
  const positional = rest.filter((a) => a !== "--project");

  if (!sub || sub === "list") {
    console.log(describeRules());
  } else if (sub === "add") {
    console.log(addRule(positional[0] as RuleDecision, positional.slice(1).join(" "), scope));
  } else if (sub === "rm" || sub === "remove") {
    console.log(removeRule(positional.join(" "), scope));
  } else if (sub === "check") {
    console.log(checkCall(positional[0] ?? "", positional.slice(1).join(" ")));
  } else {
    throw new Error("Usage: forge rules [list | add <allow|ask|deny> <rule> [--project] | rm <rule> [--project] | check <bash|edit|read|web> <target>]");
  }
}
