
import "dotenv/config";

const model = process.argv[2] ?? "forge-fast";

const prompt =
  "Explain what an AI coding agent is in exactly 3 sentences.";

async function benchmark() {
  console.log(`\nBenchmarking: ${model}\n`);

  const start = performance.now();

  const response = await fetch(
    "http://127.0.0.1:11434/api/chat",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: prompt }],
        stream: false,
        think: false,
        options: {
          num_ctx: 4096,
          num_predict: 256,
          temperature: 0.2,
        },
      }),
    }
  );

  if (!response.ok) {
    throw new Error(
      `Ollama ${response.status}: ${await response.text()}`
    );
  }

  const data = await response.json();

  const elapsed = (performance.now() - start) / 1000;

  const promptTokens = data.prompt_eval_count ?? 0;
  const outputTokens = data.eval_count ?? 0;

  const promptSeconds =
    (data.prompt_eval_duration ?? 0) / 1e9;

  const outputSeconds =
    (data.eval_duration ?? 0) / 1e9;

  console.log("Response:", data.message?.content);
  console.log("\n--- Benchmark Results ---");

  console.table({
    "Total latency": `${elapsed.toFixed(2)} s`,
    "Model loading": `${((data.load_duration ?? 0) / 1e9).toFixed(2)} s`,
    "Prompt tokens": promptTokens,
    "Prompt processing": `${promptSeconds.toFixed(2)} s`,
    "Prompt speed": promptSeconds
      ? `${(promptTokens / promptSeconds).toFixed(2)} tok/s`
      : "N/A",
    "Output tokens": outputTokens,
    "Output generation": `${outputSeconds.toFixed(2)} s`,
    "Generation speed": outputSeconds
      ? `${(outputTokens / outputSeconds).toFixed(2)} tok/s`
      : "N/A",
  });
}

benchmark().catch(console.error);
