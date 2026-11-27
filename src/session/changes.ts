import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";

export type Snapshot = {
  path: string;
  before: string | null;
};

type Change = Snapshot & {
  after: string | null;
};

function read(path: string): string | null {
  try {
    return readFileSync(resolve(process.cwd(), path), "utf8");
  } catch {
    return null;
  }
}

function isSafeRelative(path: string): boolean {
  return (
    !!path &&
    !isAbsolute(path) &&
    !path.split(/[/\\]/).includes("..")
  );
}

/**
 * Records file changes made by Forge's own edit tools so they can be
 * reviewed (/diff) and rolled back (/undo). Changes made through
 * run_command are not tracked.
 */
export class ChangeLog {
  private readonly changes: Change[] = [];

  begin(path: string): Snapshot | null {
    return isSafeRelative(path)
      ? { path, before: read(path) }
      : null;
  }

  commit(snapshot: Snapshot): void {
    const after = read(snapshot.path);

    if (after !== snapshot.before) {
      this.changes.push({ ...snapshot, after });
    }
  }

  /** Position to rewind to with undoTo(). */
  mark(): number {
    return this.changes.length;
  }

  filesSince(mark: number): string[] {
    return [...new Set(this.changes.slice(mark).map((c) => c.path))];
  }

  /** Revert every change after `mark`, newest first; stops at a conflict. */
  undoTo(mark: number): string {
    const target = Math.max(0, Math.min(mark, this.changes.length));
    const files = this.filesSince(target);
    let reverted = 0;

    while (this.changes.length > target) {
      const before = this.changes.length;
      const message = this.undo();

      if (this.changes.length === before) {
        return `Reverted ${reverted} change(s), then stopped. ${message}`;
      }

      reverted++;
    }

    return reverted
      ? `Restored ${files.length} file(s): ${files.join(", ")}`
      : "No file changes to restore.";
  }

  get count(): number {
    return this.changes.length;
  }

  files(): string[] {
    return [...new Set(this.changes.map((c) => c.path))];
  }

  clear(): void {
    this.changes.length = 0;
  }

  /** Unified diff of every changed file against its original state. */
  diff(): string {
    const dir = mkdtempSync(join(tmpdir(), "forge-diff-"));
    const parts: string[] = [];

    try {
      for (const path of this.files()) {
        const first = this.changes.find((c) => c.path === path)!;
        const now = read(path);

        if (first.before === now) {
          continue;
        }

        const a = join(dir, "a");
        const b = join(dir, "b");
        writeFileSync(a, first.before ?? "");
        writeFileSync(b, now ?? "");

        let out = "";

        try {
          out = execFileSync(
            "git",
            ["diff", "--no-index", "--no-color", "--", a, b],
            { encoding: "utf8", maxBuffer: 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] }
          );
        } catch (error) {
          // Exit code 1 means "differences found".
          out = (error as { stdout?: string }).stdout ?? "";
        }

        const body = out.split("\n").filter((l) => /^(@@|[ +-])/.test(l) && !l.startsWith("--- ") && !l.startsWith("+++ "));
        const label =
          first.before === null ? " (new file)" : now === null ? " (deleted)" : "";

        parts.push(`${path}${label}\n${body.join("\n")}`);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }

    return parts.join("\n\n");
  }

  /** Revert the most recent change. */
  undo(): string {
    const change = this.changes[this.changes.length - 1];

    if (!change) {
      return "Nothing to undo.";
    }

    if (read(change.path) !== change.after) {
      return (
        `Cannot undo: ${change.path} was modified after Forge's ` +
        "change. Resolve it manually (e.g. git checkout)."
      );
    }

    const target = resolve(process.cwd(), change.path);

    if (change.before === null) {
      if (existsSync(target)) {
        unlinkSync(target);
      }
    } else {
      writeFileSync(target, change.before);
    }

    this.changes.pop();

    return change.before === null
      ? `Undone: removed ${change.path}`
      : change.after === null
        ? `Undone: restored ${change.path}`
        : `Undone: reverted edit to ${change.path}`;
  }
}

export const changeLog = new ChangeLog();
