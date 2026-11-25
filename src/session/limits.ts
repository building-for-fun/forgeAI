function envInt(name: string, fallback: number): number {
  const value = Number.parseInt(process.env[name] ?? "", 10);

  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function envSet(name: string): boolean {
  return Number.isFinite(Number.parseInt(process.env[name] ?? "", 10));
}

// Defaults assume `num_ctx 8192` (see ollama/Modelfile.fast).
// calibrateLimits() replaces the character budgets with values derived
// from the model's real context size unless an env var is set.
export const limits = {
  maxIterations: envInt("FORGE_MAX_ITERATIONS", 12),
  maxRequestChars: envInt("FORGE_MAX_CONTEXT_CHARS", 18_000),
  maxToolOutputChars: envInt("FORGE_MAX_TOOL_OUTPUT_CHARS", 4_000),
};

const CHARS_PER_TOKEN = 3;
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
      Math.max(numCtx - numPredict, 1024) * CHARS_PER_TOKEN * SAFETY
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
    Math.floor(contextTokens * CHARS_PER_TOKEN * SAFETY * 0.5)
  );

  return { request, toolOutput: 12_000 };
}

const calibrated = new Map<string, Budget | null>();

export function applyBudget(budget: Budget): void {
  if (!envSet("FORGE_MAX_CONTEXT_CHARS")) {
    limits.maxRequestChars = budget.request;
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
    const budget = budgetFromContext(
      numCtx ?? DEFAULT_OLLAMA_NUM_CTX,
      numPredict
    );

    calibrated.set(model, budget);
    applyBudget(budget);
  } catch {
    // Not Ollama or unreachable: keep the defaults.
  }
}
