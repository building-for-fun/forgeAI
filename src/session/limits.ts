function envInt(name: string, fallback: number): number {
  const value = Number.parseInt(process.env[name] ?? "", 10);

  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function envSet(name: string): boolean {
  return Number.isFinite(Number.parseInt(process.env[name] ?? "", 10));
}

// Defaults assume `num_ctx 8192` (the conservative fallback; ollama/Modelfile.fast now uses 16384).
// calibrateLimits() replaces the character budgets with values derived
// from the model's real context size unless an env var is set.
export const limits = {
  maxIterations: envInt("FORGE_MAX_ITERATIONS", 12),
  maxRequestChars: envInt("FORGE_MAX_CONTEXT_CHARS", 18_000),
  maxToolOutputChars: envInt("FORGE_MAX_TOOL_OUTPUT_CHARS", 4_000),
};

// Code and JSON tokenize denser than prose, so assume ~2.5 chars/token;
// tune with FORGE_CHARS_PER_TOKEN if requests still overflow (lower) or
// waste context (higher).
function charsPerToken(): number {
  const value = Number.parseFloat(process.env.FORGE_CHARS_PER_TOKEN ?? "");

  return Number.isFinite(value) && value >= 1 ? value : 2.5;
}

const SAFETY = 0.9;
const MIN_REQUEST_CHARS = 6_000;
const DEFAULT_OLLAMA_NUM_CTX = 4096;
const DEFAULT_NUM_PREDICT = 1024;

export function budgetFromContext(
  numCtx: number,
  numPredict = DEFAULT_NUM_PREDICT
): { request: number; toolOutput: number } {
  const request = Math.max(
    MIN_REQUEST_CHARS,
    Math.floor(
      Math.max(numCtx - numPredict, 1024) * charsPerToken() * SAFETY
    )
  );

  return {
    request,
    toolOutput: Math.min(4_000, Math.floor(request / 5)),
  };
}

/** Parse `num_ctx` / `num_predict` from Ollama's /api/show `parameters`. */
export function parseModelParameters(parameters: string | undefined): {
  numCtx?: number;
  numPredict?: number;
} {
  const read = (key: string): number | undefined => {
    const match = new RegExp(`^\\s*${key}\\s+(\\d+)`, "m").exec(
      parameters ?? ""
    );
    return match ? Number.parseInt(match[1], 10) : undefined;
  };

  return { numCtx: read("num_ctx"), numPredict: read("num_predict") };
}

export type Budget = { request: number; toolOutput: number };

export const LOCAL_DEFAULT_BUDGET: Budget = {
  request: 18_000,
  toolOutput: 4_000,
};

/** Hosted models have large windows; cap the request to keep cost sane. */
export function hostedBudget(contextTokens: number): Budget {
  const request = Math.min(
    120_000,
    Math.floor(contextTokens * charsPerToken() * SAFETY * 0.5)
  );

  return { request, toolOutput: 12_000 };
}

function forcedNumCtx(): number | undefined {
  const forced = Number.parseInt(process.env.FORGE_NUM_CTX ?? "", 10);

  return Number.isFinite(forced) && forced > 0 ? forced : undefined;
}

/** Budget for an OpenAI-compatible provider; FORGE_NUM_CTX wins. */
export function providerBudget(contextTokens: number): Budget {
  const forced = forcedNumCtx();

  return forced ? budgetFromContext(forced) : hostedBudget(contextTokens);
}

/**
 * Context an already-loaded Ollama model really runs with (/api/ps). Models
 * without a Modelfile num_ctx get the server default, which may be larger
 * than the 4096 we would otherwise assume.
 */
export async function loadedOllamaContext(
  model: string,
  root: string
): Promise<number | undefined> {
  try {
    const response = await fetch(`${root}/api/ps`, {
      signal: AbortSignal.timeout(3000),
    });

    if (!response.ok) {
      return undefined;
    }

    const body = (await response.json()) as {
      models?: { name?: string; model?: string; context_length?: number }[];
    };
    const wanted = model.includes(":") ? model : `${model}:latest`;
    const loaded = body.models?.find(
      (m) => m.name === wanted || m.model === wanted
    )?.context_length;

    return loaded && loaded > 0 ? loaded : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Local servers such as LM Studio (and Ollama behind a provider prefix)
 * advertise the context they actually loaded; hosted defaults would be
 * far too large for them. Returns true when a budget was applied.
 */
export async function calibrateLoadedContext(
  model: string,
  baseURL: string
): Promise<boolean> {
  if (forcedNumCtx() || !/\/\/(127\.0\.0\.1|localhost|\[::1\])/.test(baseURL)) {
    return false;
  }

  const root = baseURL.replace(/\/v1\/?$/, "");

  try {
    // LM Studio: loaded_context_length is the real n_ctx.
    const response = await fetch(`${root}/api/v0/models`, {
      signal: AbortSignal.timeout(3000),
    });

    if (response.ok) {
      const body = (await response.json()) as {
        data?: { id: string; loaded_context_length?: number }[];
      };
      const loaded = body.data?.find((m) => m.id === model)
        ?.loaded_context_length;

      if (loaded) {
        applyBudget(budgetFromContext(loaded));
        return true;
      }
    }
  } catch {
    // Not LM Studio.
  }

  await calibrateLimits(model, baseURL);
  return false;
}

/** Context size reported by an "exceeds the available context" error. */
export function contextFromError(error: unknown): number | undefined {
  const text =
    error instanceof Error ? error.message : String(error ?? "");

  if (!/exceed[s_a-z ]*context/i.test(text)) {
    return undefined;
  }

  const match = /n_ctx\W+(\d+)/.exec(text) ?? /context size \((\d+)/.exec(text);

  return match ? Number.parseInt(match[1], 10) : undefined;
}

const calibrated = new Map<string, Budget | null>();

export function applyBudget(budget: Budget): void {
  if (!envSet("FORGE_MAX_CONTEXT_CHARS")) {
    limits.maxRequestChars = budget.request;
  }

  // Bigger windows afford more exploration steps (12 at 8k, up to 30).
  if (!envSet("FORGE_MAX_ITERATIONS")) {
    limits.maxIterations = Math.min(30, Math.max(12, Math.round(budget.request / 1500)));
  }

  if (!envSet("FORGE_MAX_TOOL_OUTPUT_CHARS")) {
    limits.maxToolOutputChars = budget.toolOutput;
  }
}

export async function calibrateLimits(
  model: string,
  baseURL: string
): Promise<void> {
  if (calibrated.has(model)) {
    const known = calibrated.get(model);

    if (known) {
      applyBudget(known);
    }

    return;
  }

  // Explicit context size (tokens): skips detection, e.g. for low-RAM
  // machines running a model built with a smaller num_ctx.
  const forced = forcedNumCtx();

  if (forced) {
    const budget = budgetFromContext(forced);

    calibrated.set(model, budget);
    applyBudget(budget);
    return;
  }

  calibrated.set(model, null);

  try {
    const root = baseURL.replace(/\/v1\/?$/, "");
    const response = await fetch(`${root}/api/show`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model }),
      signal: AbortSignal.timeout(4000),
    });

    if (!response.ok) {
      return;
    }

    const data = (await response.json()) as { parameters?: string };
    const { numCtx, numPredict } = parseModelParameters(data.parameters);
    const context =
      numCtx ??
      (await loadedOllamaContext(model, root)) ??
      DEFAULT_OLLAMA_NUM_CTX;
    const budget = budgetFromContext(context, numPredict);

    calibrated.set(model, budget);
    applyBudget(budget);
  } catch {
    // Not Ollama or unreachable: keep the defaults.
  }
}
