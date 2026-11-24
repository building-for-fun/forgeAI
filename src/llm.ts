import { config } from "dotenv";
import { homedir } from "node:os";
import { join } from "node:path";
import OpenAI from "openai";

// dotenv never overrides existing values, so precedence is:
// real environment > ~/.forge/.env > ./.env
config({ path: join(homedir(), ".forge", ".env"), quiet: true });
config({ quiet: true });

function envOrDefault(name: string, fallback: string): string {
  return process.env[name] || fallback;
}

export const client = new OpenAI({
  baseURL: envOrDefault("LLM_BASE_URL", "http://127.0.0.1:11434/v1"),
  apiKey: process.env.LLM_API_KEY ?? "ollama",
  timeout: 180_000,
  maxRetries: 0,
});

export const model = envOrDefault("LLM_MODEL", "forge-fast");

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