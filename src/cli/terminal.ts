
import { stdin, stdout } from "node:process";
import { createInterface } from "node:readline/promises";

import type { Interface } from "node:readline/promises";

export class Terminal {
  private rl: Interface | null = null;

  private getInterface(): Interface {
    if (!this.rl) {
      this.rl = createInterface({
        input: stdin,
        output: stdout,
      });
    }

    return this.rl;
  }

  async ask(prompt: string): Promise<string | null> {
    if (!stdin.isTTY || !stdout.isTTY) {
      return null;
    }

    try {
      return await this.getInterface().question(prompt);
    } catch (error) {
      // EOF or a closed terminal ends the session.
      if (
        error instanceof Error &&
        (error.message.includes("closed") ||
          error.message.includes("aborted"))
      ) {
        return null;
      }

      throw error;
    }
  }

  async confirm(preview: string): Promise<boolean> {
    if (!stdin.isTTY || !stdout.isTTY) {
      return false;
    }

    console.log("\n" + preview);

    const answer = await this.ask(
      "\nApply this operation? Type yes to approve: "
    );

    return answer?.trim().toLowerCase() === "yes";
  }

  close(): void {
    this.rl?.close();
    this.rl = null;
  }
}

export const terminal = new Terminal();
