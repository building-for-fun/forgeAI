/** Wall-clock guard for one model iteration, including consumption of the stream.
 * The provider's connection timeout remains independent.
 */
export function modelDeadlineMs(raw = process.env.FORGE_MODEL_DEADLINE_MS): number {
  const value = Number(raw);
  // Slow local models can take minutes to generate a long answer.
  return Number.isSafeInteger(value) && value > 0 && value <= 2_147_483_647
    ? value : 600_000;
}

export function guardModelRequest(
  parent: AbortSignal | undefined,
  deadlineMs: number,
  onProgress: (elapsedMs: number, receiving: boolean) => void,
  heartbeatMs = 15_000,
) {
  const timeout = new AbortController();
  const signal = parent ? AbortSignal.any([parent, timeout.signal]) : timeout.signal;
  const started = Date.now();
  let receiving = false;
  const timer = setTimeout(() => timeout.abort(new Error(
    `Model response exceeded ${deadlineMs}ms (FORGE_MODEL_DEADLINE_MS). Try a smaller model/context or increase the deadline.`
  )), deadlineMs);
  timer.unref();
  const progress = setInterval(() => onProgress(Date.now() - started, receiving), heartbeatMs);
  progress.unref();
  return {
    signal,
    receivedChunk() { receiving = true; },
    close() { clearTimeout(timer); clearInterval(progress); },
  };
}
