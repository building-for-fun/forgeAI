import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import OpenAI from "openai";

import { client as localClient, listModels } from "./llm";
import { forgeHome } from "./permissions/trust";

export type ProviderConfig = {
  baseUrl: string;
  apiKey?: string;
  apiKeyEnv?: string;
  models?: string[];
  // Context window in tokens; used to size request budgets.
  contextTokens?: number;
};

export const LOCAL_PROVIDER = "ollama";

// Hosted OpenAI-compatible endpoints. Each becomes usable once its
// API key is set (env var or `forge provider add`).
export const PROVIDER_PRESETS: Record<string, ProviderConfig> = {
  openai: { baseUrl: "https://api.openai.com/v1", apiKeyEnv: "OPENAI_API_KEY", contextTokens: 128_000 },
  anthropic: { baseUrl: "https://api.anthropic.com/v1/", apiKeyEnv: "ANTHROPIC_API_KEY", contextTokens: 200_000 },
  gemini: {
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai/",
    apiKeyEnv: "GEMINI_API_KEY",
    contextTokens: 128_000,
  },
  openrouter: { baseUrl: "https://openrouter.ai/api/v1", apiKeyEnv: "OPENROUTER_API_KEY", contextTokens: 128_000 },
  groq: { baseUrl: "https://api.groq.com/openai/v1", apiKeyEnv: "GROQ_API_KEY", contextTokens: 128_000 },
  lmstudio: { baseUrl: "http://127.0.0.1:1234/v1", contextTokens: 32_000 },
};

const NAME = /^[a-z0-9][a-z0-9_-]{0,31}$/i;

export function providersPath(): string {
  return join(forgeHome(), "providers.json");
}

function readUserProviders(): Record<string, ProviderConfig> {
  const path = providersPath();

  if (!existsSync(path)) return {};

  try {
    const data = JSON.parse(readFileSync(path, "utf8"))?.providers ?? {};
    const out: Record<string, ProviderConfig> = {};

    for (const [name, raw] of Object.entries<Record<string, unknown>>(data)) {
      if (NAME.test(name) && typeof raw?.baseUrl === "string") {
        out[name] = {
          baseUrl: raw.baseUrl,
          apiKey: typeof raw.apiKey === "string" ? raw.apiKey : undefined,
          apiKeyEnv: typeof raw.apiKeyEnv === "string" ? raw.apiKeyEnv : undefined,
          models: Array.isArray(raw.models)
            ? raw.models.filter((m): m is string => typeof m === "string")
            : undefined,
          contextTokens: typeof raw.contextTokens === "number" ? raw.contextTokens : undefined,
        };
      }
    }

    return out;
  } catch {
    return {};
  }
}

/** Presets merged with user-defined providers (user entries win). */
export function allProviders(): Record<string, ProviderConfig> {
  const merged: Record<string, ProviderConfig> = { ...PROVIDER_PRESETS };

  for (const [name, config] of Object.entries(readUserProviders())) {
    merged[name] = { ...merged[name], ...config };
  }

  return merged;
}

export function providerKey(config: ProviderConfig): string | undefined {
  return config.apiKey || (config.apiKeyEnv ? process.env[config.apiKeyEnv] : undefined) || undefined;
}

// Local servers (LM Studio, vLLM) can run without a key.
function needsKey(config: ProviderConfig): boolean {
  return !/^https?:\/\/(127\.0\.0\.1|localhost)/.test(config.baseUrl);
}

export function providerAvailable(config: ProviderConfig): boolean {
  return !needsKey(config) || Boolean(providerKey(config));
}

export type ResolvedModel = {
  provider: string;
  model: string;
  client: OpenAI;
  local: boolean;
  contextTokens: number;
};

const clients = new Map<string, OpenAI>();

/**
 * Model refs are `provider/model` (for example `openai/gpt-4o`,
 * `openrouter/anthropic/claude-sonnet-4`). Anything else, including
 * `ollama/<name>`, runs on the local Ollama-compatible endpoint.
 */
export function resolveModel(ref: string): ResolvedModel {
  const slash = ref.indexOf("/");
  const prefix = slash > 0 ? ref.slice(0, slash) : "";
  const providers = allProviders();

  if (prefix === LOCAL_PROVIDER) {
    return { provider: LOCAL_PROVIDER, model: ref.slice(slash + 1), client: localClient, local: true, contextTokens: 8192 };
  }

  const config = prefix ? providers[prefix] : undefined;

  if (!config) {
    return { provider: LOCAL_PROVIDER, model: ref, client: localClient, local: true, contextTokens: 8192 };
  }

  const key = providerKey(config);

  if (needsKey(config) && !key) {
    throw new Error(
      `No API key for provider "${prefix}". Set ${config.apiKeyEnv ?? "an API key"} ` +
        `or run: forge provider add ${prefix} --key <key>`
    );
  }

  let hosted = clients.get(prefix);

  if (!hosted) {
    hosted = new OpenAI({
      baseURL: config.baseUrl,
      apiKey: key ?? "none",
      timeout: 180_000,
      maxRetries: 0,
    });
    clients.set(prefix, hosted);
  }

  return {
    provider: prefix,
    model: ref.slice(slash + 1),
    client: hosted,
    local: false,
    contextTokens: config.contextTokens ?? 32_000,
  };
}

/** Provider label for a model ref, without needing credentials. */
export function providerOf(ref: string): string {
  const prefix = ref.includes("/") ? ref.slice(0, ref.indexOf("/")) : "";

  return prefix === LOCAL_PROVIDER || allProviders()[prefix] ? prefix : LOCAL_PROVIDER;
}

async function fetchProviderModels(name: string, config: ProviderConfig): Promise<string[]> {
  try {
    const key = providerKey(config);
    const response = await fetch(`${config.baseUrl.replace(/\/$/, "")}/models`, {
      headers: key ? { authorization: `Bearer ${key}` } : {},
      signal: AbortSignal.timeout(5000),
    });

    if (!response.ok) return [];

    const data = (await response.json()) as { data?: Array<{ id?: string }>; models?: Array<{ name?: string }> };
    const ids = (data.data ?? []).map((m) => m.id).filter((id): id is string => Boolean(id));

    return ids.map((id) => `${name}/${id.replace(/^models\//, "")}`);
  } catch {
    return [];
  }
}

export type ModelChoice = { ref: string; provider: string };

/** Every selectable model ref: local Ollama models plus available providers. */
export async function listAllModels(): Promise<ModelChoice[]> {
  const choices: ModelChoice[] = [];

  for (const name of (await listModels()) ?? []) {
    choices.push({ ref: name, provider: LOCAL_PROVIDER });
  }

  const remote = await Promise.all(
    Object.entries(allProviders())
      .filter(([, config]) => providerAvailable(config))
      .map(async ([name, config]) => {
        const refs = config.models?.length
          ? config.models.map((m) => `${name}/${m}`)
          : await fetchProviderModels(name, config);

        return refs.map((ref) => ({ ref, provider: name }));
      })
  );

  return [...choices, ...remote.flat().sort((a, b) => a.ref.localeCompare(b.ref))];
}

export function saveProvider(name: string, config: ProviderConfig): void {
  if (!NAME.test(name) || name === LOCAL_PROVIDER) {
    throw new Error("Provider name must be letters, digits, _ or - (and not 'ollama')");
  }

  const path = providersPath();
  const existing = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {};
  const providers = { ...(existing.providers ?? {}), [name]: config };

  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify({ ...existing, providers }, null, 2) + "\n", { mode: 0o600 });
  chmodSync(path, 0o600);
}

export function removeProvider(name: string): boolean {
  const path = providersPath();

  if (!existsSync(path)) return false;

  const existing = JSON.parse(readFileSync(path, "utf8"));

  if (!existing.providers?.[name]) return false;

  delete existing.providers[name];
  writeFileSync(path, JSON.stringify(existing, null, 2) + "\n", { mode: 0o600 });
  return true;
}
