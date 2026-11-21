import OpenAI from "openai";
import "dotenv/config";

const client = new OpenAI({
  baseURL: process.env.LLM_BASE_URL,
  apiKey: process.env.LLM_API_KEY ?? "ollama",
});

export async function askLLM(messages: OpenAI.Chat.ChatCompletionMessageParam[]) {
  const response = await client.chat.completions.create({
    model: process.env.LLM_MODEL!,
    messages,
  });

  return response.choices[0]?.message;
}