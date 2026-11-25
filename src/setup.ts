import { client, listModels, model } from "./llm";
import { LOCAL_PROVIDER, providerOf, resolveModel } from "./providers";

export type EnvironmentReport = {
  ok: boolean;
  lines: string[];
};

/** Checks that the LLM server is reachable and the default model exists. */
export async function checkEnvironment(
  active: string = model
): Promise<EnvironmentReport> {
  if (providerOf(active) !== LOCAL_PROVIDER) {
    try {
      const target = resolveModel(active);
      return { ok: true, lines: [`Using ${target.provider} · model ${target.model}`] };
    } catch (error) {
      return { ok: false, lines: [error instanceof Error ? error.message : String(error)] };
    }
  }

  const models = await listModels();
  const url = String(client.baseURL);

  if (models === null) {
    return {
      ok: false,
      lines: [
        `Cannot reach the LLM server at ${url}.`,
        "Install Ollama (https://ollama.com) and start it with: ollama serve",
        "Or point Forge at another server via LLM_BASE_URL in ~/.forge/.env",
      ],
    };
  }

  const installed = models.some(
    (name) => name === active || name === `${active}:latest`
  );

  if (!installed) {
    const fallback = active === "forge-fast"
      ? "Run: forge setup   (builds forge-fast, then needs a base model: ollama pull qwen3:4b-instruct)"
      : `Run: ollama pull ${active}`;

    return {
      ok: false,
      lines: [
        `Model "${active}" is not installed.`,
        fallback,
        models.length > 0
          ? `Installed: ${models.join(", ")}  (switch with /model <name>)`
          : "No models installed yet.",
      ],
    };
  }

  return { ok: true, lines: [`Connected to ${url} · model ${active} ready`] };
}
