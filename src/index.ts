
import { runAgent } from "./agent";

async function main() {
  console.log("Forge is starting...\n");

  const response = await runAgent(
    "Inspect package.json, src/index.ts, and src/llm.ts. " +
    "Explain how this project is structured and how " +
    "the local LLM integration works."
  );

  console.log("\nForge:\n");
  console.log(response);
}

main().catch((error) => {
  console.error("Forge failed:", error);
  process.exit(1);
});
