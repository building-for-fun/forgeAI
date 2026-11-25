
import { runAgent } from "./agent";
import { terminal } from "./cli/terminal";
import { startMcp, stopMcp } from "./mcp/client";

const USAGE =
  "Usage:\n" +
  '  forge "your prompt"   One-shot prompt\n' +
  "  forge                 Interactive TUI (Node 26+)\n";

async function main(): Promise<void> {
  const args = process.argv.slice(2);

  if (args.length === 1 && (args[0] === "--help" || args[0] === "-h")) {
    console.log(USAGE);
    return;
  }

  if (args.length === 0) {
    console.log(USAGE + "\nStart the interactive TUI with `forge` (or `npm start`).");
    return;
  }

  console.log("Forge is starting...\n");

  for (const server of await startMcp()) {
    if (server.state === "failed") {
      console.warn(`[Forge] MCP server "${server.name}" failed: ${server.error}`);
    }
  }

  const prompt = args.join(" ").trim();

  if (!prompt) {
    console.error("Please provide a non-empty prompt.");
    process.exitCode = 1;
    return;
  }

  const response = await runAgent(prompt);

  console.log(`\nForge:\n${response}`);
}

main()
  .catch((error) => {
    console.error("[Forge] Fatal error:", error);
    process.exitCode = 1;
  })
  .finally(() => {
    terminal.close();
    void stopMcp();
  });
