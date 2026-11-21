
import "dotenv/config";

const baseURL = process.env.LLM_BASE_URL!.replace(
  "localhost",
  "127.0.0.1"
);
const model = process.env.LLM_MODEL!;

const start = Date.now();

console.log("Testing Ollama with native fetch...");
console.log("Endpoint:", baseURL);

try {
  const response = await fetch(`${baseURL}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer ollama",
    },
    body: JSON.stringify({
      model,
      messages: [
        {
          role: "user",
          content: "Reply with exactly: Forge is alive",
        },
      ],
      stream: false,
    }),
    signal: AbortSignal.timeout(120_000),
  });

  console.log("HTTP status:", response.status);

  const data = await response.json();

  console.log("Response:", JSON.stringify(data, null, 2));
  console.log("Duration:", (Date.now() - start) / 1000, "seconds");
} catch (error) {
  console.error("Request failed:", error);
  console.log("Duration:", (Date.now() - start) / 1000, "seconds");
}
