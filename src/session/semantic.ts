/** Opt-in embeddings from a trusted local Ollama server only.
 * No automatic model downloads or remote endpoints. Vector caching is opt-in. */
import { openEmbeddingIndex, type OpenEmbeddingIndex } from "./embedding-index";
export type EmbeddingRole = "query" | "document";
export type SemanticOptions = {
  embed: (inputs: readonly string[], signal: AbortSignal, role: EmbeddingRole) => Promise<unknown>;
  minScore: number;
  timeoutMs: number;
  /** Internal per-call cap; decomposition shares the global bound across misses. */
  maxChunks?: number;
  signal?: AbortSignal;
  model?: string;
  grounding?: boolean;
  /** Internal: only for weak lexical hits in opted-in guarded fusion. */
  anchorRecovery?: boolean;
  openCache?: (signal: AbortSignal) => Promise<OpenEmbeddingIndex>;
};
export type SemanticCandidate = {
  documentIndex: number;
  startLine: number;
  endLine: number;
  score: number;
  sourcePath?: string;
};
export type SemanticTrace = {
  method: "cosine-fallback-v1";
  status: "skipped-lexical" | "no-candidates" | "matched" | "no-match" | "failed";
  candidateChunks: number;
  embeddedChunks: number;
  minScore: number;
  capped: boolean;
  model?: string;
  bestScore?: number;
  cache?: { mode: OpenEmbeddingIndex["mode"]; hits: number; misses: number; stored: number; notStored: number };
  topCandidates?: SemanticCandidate[];
  grounding?: {
    method: "concept-support-v1";
    status: "insufficient-query-concepts" | "no-supported-chunks" | "applied";
    requiredConcepts: string[];
    eligibleChunks: number;
    rejectedChunks: number;
    recovery?: { method: "single-concept-anchor-v1"; requiredConcepts: string[]; queryAnchors: number; eligibleChunks: number };
  };
};
export const SEMANTIC_MAX_CHUNKS = 64;
export const SEMANTIC_BATCH = 8;
const MAX_DIMENSIONS = 4096;
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;

export function unitVectors(raw: unknown, count: number): number[][] {
  if (!Array.isArray(raw) || raw.length !== count) throw new Error("Invalid embedding count");
  let dimensions = 0;
  return raw.map((value: unknown) => {
    if (!Array.isArray(value) || !value.length || value.length > MAX_DIMENSIONS ||
      value.some(v => typeof v !== "number" || !Number.isFinite(v))) throw new Error("Invalid embedding vector");
    const vector = value as number[];
    if (dimensions && dimensions !== vector.length) throw new Error("Inconsistent embedding dimensions");
    dimensions = vector.length;
    const norm = Math.hypot(...vector);
    if (!Number.isFinite(norm) || norm <= 0) throw new Error("Invalid embedding norm");
    return vector.map(v => v / norm);
  });
}

export function cosine(a: readonly number[], b: readonly number[]): number {
  if (a.length !== b.length) throw new Error("Inconsistent embedding dimensions");
  return Math.max(-1, Math.min(1, a.reduce((sum, value, i) => sum + value * b[i], 0)));
}

async function boundedJson(response: Response): Promise<unknown> {
  if (!response.ok || !response.body) throw new Error("Local embedding request failed");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let size = 0, text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_RESPONSE_BYTES) throw new Error("Embedding response too large");
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

/** Apply the embedding model's documented retrieval task instructions.
 * MiniLM uses the unchanged input; role must be explicit even for a one-chunk batch. */
export function formatEmbeddingInput(model: string, role: EmbeddingRole, text: string): string {
  switch (model.split(":")[0]) {
    case "nomic-embed-text":
      return (role === "query" ? "search_query: " : "search_document: ") + text;
    case "embeddinggemma":
      return (role === "query" ? "task: search result | query: " : "title: none | text: ") + text;
    default:
      return text;
  }
}

/** Explicit opt-in. Never reuse a hosted chat provider or its credentials.
 * Local server trust is required: Forge cannot attest what a proxy does. */
export function semanticFromEnv(signal?: AbortSignal, env = process.env, request = fetch): SemanticOptions | undefined {
  if (env.FORGE_SEMANTIC !== "1" || ["off", "0", "false"].includes((env.FORGE_REDACT ?? "").toLowerCase())) return undefined;
  const model = env.FORGE_EMBED_MODEL || "all-minilm";
  // Only known local model names; arbitrary or cloud model identifiers are rejected.
  const validModel = /^(?:all-minilm(?::(?:latest|22m|33m))?|nomic-embed-text(?::latest)?|embeddinggemma(?::latest)?)$/.test(model);
  const port = env.FORGE_EMBED_PORT || "11434";
  const validPort = /^\d{1,5}$/.test(port) && Number(port) > 0 && Number(port) <= 65535;
  const configuredScore = Number(env.FORGE_EMBED_MIN_SCORE ?? "0.45");
  const minScore = Number.isFinite(configuredScore) && configuredScore >= 0.1 && configuredScore <= 1 ? configuredScore : 0.45;
  const configuredTimeout = Number(env.FORGE_EMBED_TIMEOUT_MS ?? "60000");
  const timeoutMs = Number.isFinite(configuredTimeout) && configuredTimeout >= 1000 && configuredTimeout <= 180000 ? Math.floor(configuredTimeout) : 60000;
  const openCache = async (abort: AbortSignal): Promise<OpenEmbeddingIndex> => {
    if (!validPort || !validModel) return { mode: "unavailable" };
    try {
      // A model name can point to different weights after a pull. Require an
      // exact installed tag and a valid digest before reading or writing vectors.
      const response = await request("http://127.0.0.1:" + port + "/api/tags", {
        method: "GET", redirect: "error", signal: AbortSignal.any([abort, AbortSignal.timeout(2000)]),
      });
      const body = await boundedJson(response) as { models?: unknown };
      const tag = model.includes(":") ? model : model + ":latest";
      if (!Array.isArray(body.models)) return { mode:"unavailable" };
      const matches = body.models.filter(item => item && (item.name === tag || item.model === tag));
      if (matches.length !== 1 || typeof matches[0].digest !== "string" ||
          !/^(?:sha256:)?[a-f0-9]{64}$/i.test(matches[0].digest)) return { mode:"unavailable" };
      const digest: string = matches[0].digest.toLowerCase().replace(/^sha256:/,"");
      const opened = await openEmbeddingIndex(JSON.stringify([port,tag,digest]), process.cwd(), env.FORGE_HOME);
      if (!opened.index) return opened;
      const inner = opened.index;
      return {mode:opened.mode,index:{
        get: (input,dimensions) => inner.get(formatEmbeddingInput(model,"document",input),dimensions),
        put: (input,vector) => inner.put(formatEmbeddingInput(model,"document",input),vector),
        close: () => inner.close(),
      }};
    } catch { return { mode:"unavailable" }; }
  };
  return {
    minScore, timeoutMs, signal,
    ...(env.FORGE_EMBED_CACHE === "1" ? { openCache } : {}), ...(validModel ? { model } : {}),
    ...(env.FORGE_SEMANTIC_GROUNDING === "1" ? { grounding: true } : {}),
    async embed(inputs, abort, role) {
      if (!validPort || !validModel || !inputs.length || inputs.length > SEMANTIC_BATCH) {
        throw new Error("Invalid local embedding configuration");
      }
      const response = await request("http://127.0.0.1:" + port + "/api/embed", {
        method: "POST", redirect: "error", signal: abort,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model, input: inputs.map(text => formatEmbeddingInput(model, role, text)), truncate: false, keep_alive: "30s" }),
      });
      const body = await boundedJson(response) as { embeddings?: unknown };
      return body.embeddings;
    },
  };
}



