
import { runAgent } from "./agent";

async function main() {
  console.log("Forge is starting...\n");

  const response = await runAgent(
    "Find where the OpenAI client is initialized in this " +
    "project. Search the source code, read the relevant file, " +
    "and explain how the client is configured."
  );

  console.log("\nForge:\n");
  console.log(response);
}

main().catch((error) => {
  console.error("Forge failed:", error);
  process.exit(1);
});
