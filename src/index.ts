import { askLLM } from "./llm";

async function main() {
  console.log("Forge is starting...");

  const response = await askLLM([
    {
      role: "user",
      content: "Explain what an AI coding agent is in 3 sentences.",
    },
  ]);

  console.log("\nResponse from AI:\n");
  console.log(response);
}

main().catch((error) => {
  console.error("Forge failed:", error);
  process.exit(1);
});