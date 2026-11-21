
import "dotenv/config";

const start = Date.now();

const response = await fetch(
  "http://127.0.0.1:11434/api/chat",
  {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
        model: process.env.LLM_MODEL,
        messages: [
            {
            role: "user",
            content: "Reply with exactly: Forge is alive",
            },
        ],
        think: false,
        stream: true,
        options: {
            num_predict: 64,
        },
    }),
    signal: AbortSignal.timeout(180_000),
  }
);

console.log("HTTP Status:", response.status);
console.log(
  "Time to headers:",
  ((Date.now() - start) / 1000).toFixed(1),
  "seconds"
);

if (!response.ok || !response.body) {
  throw new Error(await response.text());
}

const reader = response.body.getReader();
const decoder = new TextDecoder();

while (true) {
  const { done, value } = await reader.read();

  if (done) break;

  process.stdout.write(decoder.decode(value));
}

console.log(
  "\nTotal duration:",
  ((Date.now() - start) / 1000).toFixed(1),
  "seconds"
);
