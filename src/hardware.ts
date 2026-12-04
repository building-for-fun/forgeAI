import { execFile } from "node:child_process";
import { arch, platform, totalmem } from "node:os";
import { promisify } from "node:util";

const run = promisify(execFile);

const GIB = 1024 ** 3;
const MIN_CTX = 2048;
// Long prompts are slow to process locally; don't auto-pick more than this.
const MAX_AUTO_CTX = 32_768;
// Runtime buffers, compute graph and the OS need room beyond weights + KV.
const OVERHEAD_BYTES = 1.5 * GIB;

export type Hardware = {
  /** Memory the model and its KV cache can use, in bytes. */
  usableBytes: number;
  description: string;
};

/** Apple Silicon shares RAM with the GPU; Metal allows roughly 2/3 (3/4 on larger machines). */
export function appleUsableBytes(totalBytes: number): number {
  return Math.floor(totalBytes * (totalBytes >= 36 * GIB ? 0.75 : 0.66));
}

async function nvidiaFreeBytes(): Promise<number | undefined> {
  try {
    const { stdout } = await run(
      "nvidia-smi",
      ["--query-gpu=memory.free", "--format=csv,noheader,nounits"],
      { timeout: 3000 }
    );
    const mib = stdout
      .split("\n")
      .map((line) => Number.parseInt(line, 10))
      .filter(Number.isFinite);

    return mib.length ? Math.max(...mib) * 1024 ** 2 : undefined;
  } catch {
    return undefined;
  }
}

export async function detectHardware(): Promise<Hardware> {
  const total = totalmem();

  if (platform() === "darwin" && arch() === "arm64") {
    return {
      usableBytes: appleUsableBytes(total),
      description: `Apple Silicon, ${(total / GIB).toFixed(0)} GB unified memory`,
    };
  }

  const vram = await nvidiaFreeBytes();

  if (vram) {
    return {
      usableBytes: vram,
      description: `NVIDIA GPU, ${(vram / GIB).toFixed(1)} GB free VRAM`,
    };
  }

  return {
    usableBytes: Math.floor(total * 0.5),
    description: `CPU, ${(total / GIB).toFixed(0)} GB RAM (half assumed usable)`,
  };
}

export type ModelShape = {
  /** Size of the model weights in bytes. */
  modelBytes: number;
  /** f16 KV cache bytes per token. */
  kvBytesPerToken: number;
  /** Largest context the model supports. */
  maxContext: number;
};

/** Derive KV cache cost and context limit from Ollama's /api/show `model_info`. */
export function parseModelShape(
  info: Record<string, unknown> | undefined,
  modelBytes: number
): ModelShape | undefined {
  const archName = info?.["general.architecture"];

  if (!info || typeof archName !== "string") {
    return undefined;
  }

  const num = (key: string): number | undefined => {
    const value = info[`${archName}.${key}`];

    return typeof value === "number" && value > 0 ? value : undefined;
  };

  const blocks = num("block_count");
  const heads = num("attention.head_count");
  const kvHeads = num("attention.head_count_kv") ?? heads;
  const embedding = num("embedding_length");
  const keyLen =
    num("attention.key_length") ?? (embedding && heads ? embedding / heads : undefined);
  const valueLen = num("attention.value_length") ?? keyLen;
  const maxContext = num("context_length");

  if (!blocks || !kvHeads || !keyLen || !valueLen || !maxContext) {
    return undefined;
  }

  return {
    modelBytes,
    kvBytesPerToken: blocks * kvHeads * (keyLen + valueLen) * 2,
    maxContext,
  };
}

/** Largest context (multiple of 1024) that fits in memory, capped by the model's own limit. */
export function fitContext(hw: Hardware, shape: ModelShape): number {
  const free = hw.usableBytes - shape.modelBytes - OVERHEAD_BYTES;
  const fit = Math.floor(free / shape.kvBytesPerToken / 1024) * 1024;

  return Math.max(
    MIN_CTX,
    Math.min(fit, shape.maxContext, MAX_AUTO_CTX)
  );
}

async function loadShape(
  model: string,
  ollamaRoot: string
): Promise<ModelShape | undefined> {
  try {
    const show = await fetch(`${ollamaRoot}/api/show`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model }),
      signal: AbortSignal.timeout(4000),
    });

    if (!show.ok) {
      return undefined;
    }

    const data = (await show.json()) as {
      model_info?: Record<string, unknown>;
    };
    const tags = await fetch(`${ollamaRoot}/api/tags`, {
      signal: AbortSignal.timeout(4000),
    });
    const listed = tags.ok
      ? ((await tags.json()) as { models?: { name: string; size: number }[] })
          .models
      : undefined;
    const wanted = model.includes(":") ? model : `${model}:latest`;
    const size = listed?.find((m) => m.name === wanted)?.size;

    return parseModelShape(data.model_info, size ?? 0);
  } catch {
    return undefined;
  }
}

/** Ask Ollama about a local model and pick a context size that fits this machine. */
export async function suggestContext(
  model: string,
  ollamaRoot: string
): Promise<{ numCtx: number; description: string } | undefined> {
  const shape = await loadShape(model, ollamaRoot);

  if (!shape) {
    return undefined;
  }

  const hw = await detectHardware();

  return { numCtx: fitContext(hw, shape), description: hw.description };
}

/**
 * How many requests with `numCtx` tokens of context fit at once: the weights
 * are shared, but every concurrent slot needs its own KV cache.
 */
export function fitParallel(
  hw: Hardware,
  shape: ModelShape,
  numCtx: number,
  max: number
): number {
  const free = hw.usableBytes - shape.modelBytes - OVERHEAD_BYTES;
  const slots = Math.floor(free / (shape.kvBytesPerToken * numCtx));

  return Math.max(1, Math.min(slots, max));
}

/** Concurrency for a local Ollama model on this machine, or undefined if unknown. */
export async function suggestParallel(
  model: string,
  ollamaRoot: string,
  numCtx: number,
  max: number
): Promise<number | undefined> {
  const shape = await loadShape(model, ollamaRoot);

  return shape
    ? fitParallel(await detectHardware(), shape, numCtx, max)
    : undefined;
}
