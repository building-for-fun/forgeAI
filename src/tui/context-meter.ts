import type { ContextStats } from "../session/context";

const WIDTH = 10;

export function contextPercent(stats: ContextStats): number {
  if (stats.contextBudgetChars <= 0) {
    return 0;
  }

  return Math.min(
    100,
    Math.round(
      (stats.estimatedContextChars / stats.contextBudgetChars) * 100
    )
  );
}

export function renderContextMeter(stats: ContextStats): string {
  const percent = contextPercent(stats);
  const filled = Math.round((percent / 100) * WIDTH);

  return (
    "▰".repeat(filled) +
    "▱".repeat(WIDTH - filled) +
    ` ${percent}% context`
  );
}

/** Color shifts as the window fills so pressure is visible at a glance. */
export function contextColor(
  percent: number,
  colors: { ok: string; warn: string; danger: string }
): string {
  if (percent >= 90) {
    return colors.danger;
  }

  return percent >= 70 ? colors.warn : colors.ok;
}

export function formatTokens(count: number): string {
  return count >= 1000 ? `${(count / 1000).toFixed(1)}k` : String(count);
}
