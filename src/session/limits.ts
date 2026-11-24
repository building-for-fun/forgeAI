function envInt(name: string, fallback: number): number {
  const value = Number.parseInt(process.env[name] ?? "", 10);

  return Number.isFinite(value) && value > 0 ? value : fallback;
}

// Defaults assume `num_ctx 8192` (see ollama/Modelfile.fast).
// Roughly 3-4 characters per token.
export const limits = {
  maxIterations: envInt("FORGE_MAX_ITERATIONS", 12),
  maxRequestChars: envInt("FORGE_MAX_CONTEXT_CHARS", 18_000),
  maxToolOutputChars: envInt("FORGE_MAX_TOOL_OUTPUT_CHARS", 4_000),
};
