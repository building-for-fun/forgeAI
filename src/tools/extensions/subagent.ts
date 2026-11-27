import type { CustomAgent } from "../../extensions/registry";
import { resolveAgentTools } from "../../extensions/registry";

export const MAX_RESULT_CHARS = 3_000;

export const EXPLORE_AGENT: CustomAgent = {
  name: "explore",
  description: "Read-only researcher for questions about the codebase",
  tools: [],
  prompt:
    "You research the codebase using read-only tools. Do not guess: " +
    "cite file paths and line numbers you actually read.",
  source: "built-in",
};

export type SubagentOptions = {
  /** Keep only tools that never modify anything (safe to run in parallel). */
  readOnly?: boolean;
};

/** Runs one custom agent in a fresh AgentSession and returns its answer. */
export async function runSubagent(
  definition: CustomAgent,
  task: string,
  options: SubagentOptions = {}
): Promise<string> {
  // Imported lazily: the agent module depends on the tool registry.
  const { toolRegistry } = await import("../index");
  const { AgentSession } = await import("../../session/agent-session");

  let allowed = resolveAgentTools(definition.tools, toolRegistry.getNames());

  if (options.readOnly) {
    allowed = allowed.filter((name) => toolRegistry.isReadOnly(name));
  }

  const session = new AgentSession(
    `You are the "${definition.name}" agent working in this repository.\n` +
      "Complete the task, then reply with a concise final answer.\n\n" +
      definition.prompt,
    { allowedTools: allowed, subagent: true }
  );

  if (definition.model) {
    session.setModel(definition.model);
  }

  const answer = await session.send(task);

  return answer.length > MAX_RESULT_CHARS
    ? `${answer.slice(0, MAX_RESULT_CHARS)}\n[truncated]`
    : answer;
}

/** Runs `worker` over `items` with at most `limit` in flight; keeps order. */
export async function mapLimit<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;

  const lane = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await worker(items[index], index);
    }
  };

  await Promise.all(
    Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, lane)
  );

  return results;
}
