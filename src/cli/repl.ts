import { expandCommand } from "../extensions/registry";

import { createAgentSession } from "../agent";
import { terminal } from "./terminal";

export function showHelp(): void {
  console.log(`
Forge commands:

  /help      Show this help
  /clear     Clear conversation history
  /status    Show current session status
  /exit      Exit Forge
  /quit      Exit Forge

Type any other message to ask Forge to work on a task.
`);
}

export async function startREPL(): Promise<void> {
  const session = createAgentSession();

  console.log("\n⚒ Forge Interactive");
  console.log("Type /help for commands, /exit to quit.\n");

  while (true) {
    const input = await terminal.ask("forge> ");

    if (input === null) {
      break;
    }

    const prompt = input.trim();

    if (!prompt) {
      continue;
    }

    if (prompt === "/exit" || prompt === "/quit") {
      break;
    }

    if (prompt === "/help") {
      showHelp();
      continue;
    }

    if (prompt === "/clear") {
      session.clear();
      console.log("Conversation cleared.\n");
      continue;
    }

    if (prompt === "/status") {
      const stats = session.getStats();

      console.log(
        `\nModel: forge-fast\n` +
        `Completed turns: ${session.getTurnCount()}\n` +
        `Retained in last context: ${stats.retainedTurns}\n` +
        `Omitted from last context: ${stats.omittedTurns}\n` +
        `Estimated request size: ` +
        `${stats.estimatedContextChars}/` +
        `${stats.contextBudgetChars} chars\n` +
        `History: in memory (not persisted)\n`
      );

      continue;
    }

    const expanded = expandCommand(prompt);

    if (expanded) {
      try {
        console.log(`\nForge:\n${await session.send(expanded)}\n`);
      } catch (error) {
        console.error("\n[Forge] Task failed:", error);
      }

      continue;
    }

    if (prompt.startsWith("/")) {
      console.log(`Unknown command: ${prompt}`);
      continue;
    }

    try {
      const response = await session.send(prompt);

      console.log(`\nForge:\n${response}\n`);
    } catch (error) {
      console.error("\n[Forge] Task failed:", error);
    }
  }

  console.log("\nGoodbye from Forge.");
}
