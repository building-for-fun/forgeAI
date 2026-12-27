/** Opt-in read-loop recovery. Never authorizes calls or retries writes. */
const READS = new Set(["read_file", "list_files", "glob_files", "search_files"]);
const SEARCHES = new Set(["glob_files", "search_files"]);
export type ReadOutcome = { name: string; status: string; message: string; loopBlocked: boolean };
export type ToolRecoveryTrace = {
  method: "read-progress-v1";
  consecutiveStalledBatches: number;
  failedReads: number;
  emptySearches: number;
  loopBlockedCalls: number;
  forcedFinal: boolean;
};

/** Normalize only JSON spelling (not paths, defaults, or tool arguments sent to
 * the registry). Used in loop detection for the four built-in read tools. */
export function canonicalReadArgs(name: string, raw: string): string {
  if (!READS.has(name)) return raw;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return raw;
    const entries = Object.entries(parsed).sort(([a],[b]) => a.localeCompare(b));
    return JSON.stringify(Object.fromEntries(entries));
  } catch { return raw; }
}

function emptySearch(outcome: ReadOutcome): boolean {
  if (outcome.status !== "success" || !SEARCHES.has(outcome.name)) return false;
  if (/^No matches\b/i.test(outcome.message)) return true;
  try {
    const value = JSON.parse(outcome.message.split("\n[hook]")[0]);
    return Array.isArray(value?.files) && value.files.length === 0 && value.truncated !== true;
  } catch { return false; }
}

export class ReadRecovery {
  private stalled = 0;
  private failed = 0;
  private empty = 0;
  private blocked = 0;

  /** A batch stalls only when EVERY outcome is a failed or empty built-in read.
   * A successful read, a non-read operation, or a rejected operation resets
   * the consecutive counter. Never infer whether the original task is done. */
  observe(batch: readonly ReadOutcome[]): void {
    for (const outcome of batch) {
      if (!READS.has(outcome.name)) continue;
      if (outcome.status === "error") this.failed++;
      if (emptySearch(outcome)) this.empty++;
      if (outcome.loopBlocked) this.blocked++;
    }
    const stalled = batch.length > 0 && batch.every(outcome =>
      READS.has(outcome.name) && (outcome.status === "error" || emptySearch(outcome)));
    this.stalled = stalled ? this.stalled+1 : 0;
  }

  shouldFinalize(): boolean { return this.stalled >= 2; }
  snapshot(forcedFinal: boolean): ToolRecoveryTrace {
    return {method:"read-progress-v1",consecutiveStalledBatches:this.stalled,
      failedReads:this.failed,emptySearches:this.empty,loopBlockedCalls:this.blocked,forcedFinal};
  }
}
