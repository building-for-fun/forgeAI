import "dotenv/config";
import OpenAI from "openai";

const baseURL = process.env.LLM_BASE_URL;
const model = process.env.LLM_MODEL;

if (!baseURL || !model) {
  throw new Error("Missing LLM_BASE_URL or LLM_MODEL in .env");
}

const client = new OpenAI({
  baseURL,
  apiKey: process.env.LLM_API_KEY ?? "ollama",
  timeout: 180_000,
  maxRetries: 0,
});

export async function askLLM(
  messages: OpenAI.Chat.ChatCompletionMessageParam[]
) {
  console.log(`[Forge] Sending request to ${model}...`);

  const startTime = Date.now();

  try {
    const response = await client.chat.completions.create({
      model,
      messages,
      stream: false,
    });

    console.log(
      `[Forge] Response received in ${((Date.now() - startTime) / 1000).toFixed(1)}s`
    );

    return response.choices[0]?.message;
  } catch (error) {
    console.error("[Forge] LLM request failed:", error);
    throw error;
  }
}
