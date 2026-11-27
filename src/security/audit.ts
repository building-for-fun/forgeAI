import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

import { forgeHome } from "../permissions/trust";
import { redact } from "./redact";

export type AuditRecord = {
  tool: string;
  // Command line, path or URL the call acted on.
  target: string;
  decision: "allowed" | "denied";
  via: string;
  rule?: string;
  status?: string;
  durationMs?: number;
};

const clip = (text: string, max = 400): string =>
  text.length > max ? text.slice(0, max) + "…" : text;

// One JSON object per line in ~/.forge/audit/<date>.jsonl. Never throws:
// auditing must not break a tool call. FORGE_AUDIT=0 disables it.
export function audit(record: AuditRecord): void {
  if (process.env.FORGE_AUDIT === "0") return;

  try {
    const now = new Date();
    const dir = join(forgeHome(), "audit");

    mkdirSync(dir, { recursive: true, mode: 0o700 });
    appendFileSync(
      join(dir, `${now.toISOString().slice(0, 10)}.jsonl`),
      JSON.stringify({
        ts: now.toISOString(),
        cwd: process.cwd(),
        ...record,
        target: redact(clip(record.target)),
      }) + "\n",
      { mode: 0o600 }
    );
  } catch {
    // Ignore audit failures.
  }
}
