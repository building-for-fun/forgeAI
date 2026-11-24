export class PromptHistory {
  private readonly entries: string[] = [];
  private cursor = 0;
  private draft = "";

  constructor(private readonly max = 100) {}

  push(prompt: string): void {
    if (prompt && this.entries.at(-1) !== prompt) {
      this.entries.push(prompt);

      if (this.entries.length > this.max) {
        this.entries.shift();
      }
    }

    this.cursor = this.entries.length;
  }

  /** Move to an older entry, saving the in-progress draft first. */
  previous(current: string): string | null {
    if (this.entries.length === 0 || this.cursor === 0) {
      return null;
    }

    if (this.cursor === this.entries.length) {
      this.draft = current;
    }

    this.cursor--;
    return this.entries[this.cursor];
  }

  next(): string | null {
    if (this.cursor >= this.entries.length) {
      return null;
    }

    this.cursor++;

    return this.cursor === this.entries.length
      ? this.draft
      : this.entries[this.cursor];
  }
}
