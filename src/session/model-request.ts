/** Wall-clock guard for one model iteration, including consumption of the stream.
 * The provider's connection timeout remains independent.
 */
export function modelDeadlineMs(raw = process.env.FORGE_MODEL_DEADLINE_MS): number {
  const value = Number(raw);
  // Slow local models can take minutes to generate a long answer.
  return Number.isSafeInteger(value) && value > 0 && value <= 2_147_483_647
    ? value : 600_000;
}

export type ModelProgress = {
  elapsedMs: number;
  receiving: boolean;
  phase: "waiting" | "streaming" | "idle";
  firstChunkMs: number | null;
  firstContentMs: number | null;
  sinceLastChunkMs: number | null;
  sinceLastContentMs: number | null;
  chunks: number;
  contentChars: number;
  maxChunkGapMs: number;
  deadlineMs: number;
};

export type ModelMetrics = ModelProgress & {
  outcome: "completed" | "deadline" | "aborted" | "error";
  finishReason: string | null;
  providerUsage?: { promptTokens: number; completionTokens: number };
};

// An idle stream is diagnostic only: it may still be computing a response.
const IDLE_MS = 30_000;

export function guardModelRequest(
  parent: AbortSignal | undefined,
  deadlineMs: number,
  onProgress: (elapsedMs: number, receiving: boolean, metrics: ModelProgress) => void,
  heartbeatMs = 15_000,
  now = Date.now,
) {
  const timeout = new AbortController();
  const signal = parent ? AbortSignal.any([parent, timeout.signal]) : timeout.signal;
  const started = now();
  let firstChunkMs: number | null = null;
  let firstContentMs: number | null = null;
  let lastChunkMs: number | null = null;
  let lastContentMs: number | null = null;
  let chunks = 0, contentChars = 0, maxChunkGapMs = 0;
  const elapsed = () => Math.max(0, now() - started);
  const expire = () => timeout.abort(new Error(
    `Model response exceeded ${deadlineMs}ms (FORGE_MODEL_DEADLINE_MS). Try a smaller model/context or increase the deadline.`
  ));
  const checkDeadline = () => {
    if (!signal.aborted && elapsed() >= deadlineMs) expire();
    signal.throwIfAborted();
  };
  const snapshot = (): ModelProgress => {
    const elapsedMs = elapsed();
    const sinceLastChunkMs = lastChunkMs === null ? null : Math.max(0, elapsedMs - lastChunkMs);
    return {
      elapsedMs, receiving: chunks > 0,
      phase: sinceLastChunkMs === null ? "waiting" : sinceLastChunkMs >= IDLE_MS ? "idle" : "streaming",
      firstChunkMs, firstContentMs, sinceLastChunkMs,
      sinceLastContentMs: lastContentMs === null ? null : Math.max(0, elapsedMs - lastContentMs),
      chunks, contentChars, maxChunkGapMs, deadlineMs,
    };
  };
  const timer = setTimeout(expire, deadlineMs);
  timer.unref();
  const progress = setInterval(() => {
    if (signal.aborted) return;
    if (elapsed() >= deadlineMs) expire();
    const metrics = snapshot();
    onProgress(metrics.elapsedMs, metrics.receiving, metrics);
  }, heartbeatMs);
  progress.unref();
  return {
    signal,
    snapshot,
    checkDeadline,
    outcome(completed: boolean): ModelMetrics["outcome"] {
      return completed ? "completed" : signal.aborted
        ? (timeout.signal.aborted && signal.reason === timeout.signal.reason ? "deadline" : "aborted")
        : "error";
    },
    receivedChunk(chars = 0) {
      const time = elapsed();
      firstChunkMs ??= time;
      if (lastChunkMs !== null) maxChunkGapMs = Math.max(maxChunkGapMs, time - lastChunkMs);
      lastChunkMs = time;
      chunks++;
      if (chars > 0) {
        firstContentMs ??= time;
        lastContentMs = time;
        contentChars += chars;
      }
    },
    close() { clearTimeout(timer); clearInterval(progress); },
  };
}
