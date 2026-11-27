import type { ChangeLog } from "./changes";

export type Checkpoint = {
  prompt: string;
  // Conversation turns before this prompt; null once history was compacted.
  turnIndex: number | null;
  // ChangeLog position before this prompt ran.
  mark: number;
};

export type RewindScope = "code" | "chat" | "both";

/** One checkpoint per user prompt, so /rewind can go back to before it. */
export class Checkpoints {
  private items: Checkpoint[] = [];

  record(prompt: string, turnIndex: number, mark: number): void {
    this.items.push({ prompt: prompt.replace(/\s+/g, " ").trim().slice(0, 70), turnIndex, mark });
  }

  list(): readonly Checkpoint[] {
    return this.items;
  }

  get(n: number): Checkpoint | undefined {
    return this.items[n - 1];
  }

  // Compaction rewrites turn indices; code rewinds still work.
  detachConversation(): void {
    this.items = this.items.map((c) => ({ ...c, turnIndex: null }));
  }

  // Checkpoints from n onwards no longer exist after rewinding chat to n.
  dropFrom(n: number): void {
    this.items = this.items.slice(0, n - 1);
  }

  clear(): void {
    this.items = [];
  }

  /** Files Forge changed from this checkpoint until now. */
  filesSince(n: number, log: ChangeLog): string[] {
    const cp = this.get(n);

    return cp ? log.filesSince(cp.mark) : [];
  }
}

export const checkpoints = new Checkpoints();
