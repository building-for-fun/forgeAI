
import { runAgent } from "../agent";
import { terminal } from "./terminal";

function showHelp(): void {
  console.log(`
Forge commands:

  /help      Show this help
  /exit      Exit Forge
  /quit      Exit Forge

Type any other message to ask Forge to work on a task.
`);
}

export async function startREPL(): Promise<void> {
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

    if (prompt.startsWith("/")) {
      console.log(`Unknown command: ${prompt}`);
      continue;
    }

    try {
      const response = await runAgent(prompt);

      console.log(`\nForge:\n${response}\n`);
    } catch (error) {
      console.error("\n[Forge] Task failed:", error);
    }
  }

  console.log("\nGoodbye from Forge.");
}

export { showHelp };
