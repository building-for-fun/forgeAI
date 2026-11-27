import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { forgeHome, resolveProjectRoot } from "../permissions/trust";

export type AuditEntry = {
  ts: string;
  cwd: string;
  tool: string;
  target: string;
  decision: "allowed" | "denied";
  via: string;
  rule?: string;
  status?: string;
  durationMs?: number;
};

export type AuditQuery = {
  // Only entries from this project root (default: every project).
  root?: string;
  deniedOnly?: boolean;
  tool?: string;
  sinceMs?: number;
  limit?: number;
};

// "30m", "12h", "7d" -> milliseconds.
export function parseSince(text: string): number {
  const match = /^(\d+)([mhd])$/.exec(text.trim());

  if (!match) throw new Error(`Invalid duration "${text}" (use e.g. 30m, 12h, 7d)`);

  const unit = { m: 60_000, h: 3_600_000, d: 86_400_000 }[match[2] as "m" | "h" | "d"];

  return Number(match[1]) * unit;
}

export function readAudit(query: AuditQuery = {}, now = Date.now()): AuditEntry[] {
  const dir = join(forgeHome(), "audit");

  if (!existsSync(dir)) return [];

  const entries: AuditEntry[] = [];

  for (const file of readdirSync(dir).filter((f) => f.endsWith(".jsonl")).sort()) {
    for (const line of readFileSync(join(dir, file), "utf8").split("\n")) {
      if (!line.trim()) continue;

      try {
        entries.push(JSON.parse(line) as AuditEntry);
      } catch {
        // Skip a corrupt line.
      }
    }
  }

  const filtered = entries.filter(
    (e) =>
      (!query.root || e.cwd === query.root || e.cwd.startsWith(query.root + "/")) &&
      (!query.deniedOnly || e.decision === "denied" || e.via === "user-deny") &&
      (!query.tool || e.tool === query.tool) &&
      (!query.sinceMs || now - Date.parse(e.ts) <= query.sinceMs)
  );

  return query.limit ? filtered.slice(-query.limit) : filtered;
}

export function formatAudit(entries: AuditEntry[], showProject = false): string {
  if (entries.length === 0) return "No audit entries.";

  const rows = entries.map((e) => {
    const d = new Date(e.ts);
    const p = (n: number): string => String(n).padStart(2, "0");
    const time = `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
    const mark = e.decision === "denied" || e.via === "user-deny" ? "DENIED " : e.status === "error" ? "FAILED " : "ok     ";
    const via = e.rule ? `${e.via} [${e.rule}]` : e.via;
    const project = showProject ? `${e.cwd}  ` : "";

    return `${time}  ${mark}${project}${e.tool}: ${e.target.replace(/\s+/g, " ")}  (${via})`;
  });
  const denied = entries.filter((e) => e.decision === "denied" || e.via === "user-deny").length;
  const failed = entries.filter((e) => e.status === "error").length;

  return `${rows.join("\n")}\n\n${entries.length} entries, ${denied} denied, ${failed} failed`;
}

// `forge audit [--denied] [--tool t] [--since 7d] [--all] [-n N] [--json]`
export function runAuditCommand(args: string[]): void {
  const query: AuditQuery = { root: resolveProjectRoot(), limit: 50 };
  let json = false;
  let all = false;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    const value = (): string => {
      const v = args[++i];
      if (!v) throw new Error(`${arg} needs a value`);
      return v;
    };

    if (arg === "--denied") query.deniedOnly = true;
    else if (arg === "--all") all = true;
    else if (arg === "--json") json = true;
    else if (arg === "--tool") query.tool = value();
    else if (arg === "--since") query.sinceMs = parseSince(value());
    else if (arg === "-n") query.limit = Math.max(1, Number.parseInt(value(), 10) || 50);
    else throw new Error(`Unknown option for audit: ${arg}`);
  }

  if (all) query.root = undefined;

  const entries = readAudit(query);

  console.log(
    json
      ? entries.map((e) => JSON.stringify(e)).join("\n")
      : formatAudit(entries, all)
  );
}
