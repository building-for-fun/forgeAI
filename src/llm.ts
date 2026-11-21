import "dotenv/config";
import OpenAI from "openai";

function requiredEnv(name: string): string {
  const value = process.env[name];

  if (!value) {
    throw new Error(`Missing environment variable: ${name}`);
  }

  return value;
}

export const client = new OpenAI({
  baseURL: requiredEnv("LLM_BASE_URL"),
  apiKey: process.env.LLM_API_KEY ?? "ollama",
  timeout: 180_000,
  maxRetries: 0,
});

export const model = requiredEnv("LLM_MODEL");

export async function askLLM(
  messages: OpenAI.Chat.ChatCompletionMessageParam[]
) {
  console.log(`[Forge] Sending request to ${model}...`);

  const startTime = Date.now();

  try {
    const response = await client.chat.completions.create({
      model,
      messages,
    });

    console.log(
      `[Forge] Response received in ${(
        (Date.now() - startTime) /
        1000
      ).toFixed(1)}s`
    );

    return response.choices[0]?.message;
  } catch (error) {
    console.error("[Forge] LLM request failed:", error);
    throw error;
  }
}