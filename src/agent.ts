import { askLLM } from "./llm";

async function main() {
  const response = await askLLM([
    {
      role: "user",
      content: "Explain what an AI coding agent is in 3 sentences.",
    },
  ]);

  console.log(response.content);
}

main();