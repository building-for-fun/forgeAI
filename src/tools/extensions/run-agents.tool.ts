import { z } from "zod";

import { suggestParallel } from "../../hardware";
import { client, model } from "../../llm";
import { limits } from "../../session/limits";
import { type CustomAgent, loadAgents } from "../../extensions/registry";
import { defineTool, failure, success } from "../types";
import { EXPLORE_AGENT, mapLimit, runSubagent } from "./subagent";

const MAX_TASKS = 4;

const FALLBACK_PARALLEL = 3;

/** FORGE_MAX_PARALLEL when set, else null (derive from the machine). */
export function forcedParallel(): number | null {
  const value = Number(process.env.FORGE_MAX_PARALLEL);
  return Number.isInteger(value) && value > 0 ? value : null;
}

/**
 * Local models share one machine: each concurrent agent needs its own KV
 * cache, so cap by free memory. Remote providers scale, so use the batch cap.
 */
export async function maxParallel(): Promise<number> {
  const forced = forcedParallel();

  if (forced) {
    return forced;
  }

  const baseURL = String(client.baseURL);

  if (!/\/\/(127\.0\.0\.1|localhost|\[::1\])/.test(baseURL)) {
    return MAX_TASKS;
  }

  // The request budget is in characters; ~2.25 chars per token.
  const numCtx = Math.round(limits.maxRequestChars / 2.25);

  return (
    (await suggestParallel(
      model,
      baseURL.replace(/\/v1\/?$/, ""),
      numCtx,
      MAX_TASKS
    )) ?? FALLBACK_PARALLEL
  );
}

export const runAgents = defineTool({
  name: "run_agents",
  description:
    "Run several independent READ-ONLY research tasks in parallel, each in " +
    "its own fresh context, and return all answers. Use for questions about " +
    "different parts of the codebase. Subagents cannot edit files or run " +
    "commands. Omit agent to use the built-in explorer.",
  access: "write",

  schema: z.strictObject({
    tasks: z
      .array(
        z.strictObject({
          agent: z
            .string()
            .max(50)
            .optional()
            .describe("Custom agent name (default: explore)"),
          task: z.string().min(1).max(2000).describe(
            "Complete task description; the agent sees nothing else"
          ),
        })
      )
      .min(1)
      .max(MAX_TASKS)
      .describe(`Independent tasks (max ${MAX_TASKS})`),
  }),

  // The subagents are restricted to read-only tools, so nothing to approve.
  autoApprove: () => true,
  affectedPath: undefined,
  permissionKey: ({ tasks }) => `run_agents: ${tasks.length}`,
  preview: ({ tasks }) =>
    `Run ${tasks.length} agents in parallel:\n` +
    tasks.map((t, i) => `${i + 1}. ${t.agent ?? "explore"}: ${t.task}`).join("\n"),

  async execute({ tasks }) {
    const agents = loadAgents();
    const resolved: { definition: CustomAgent; task: string }[] = [];

    for (const { agent, task } of tasks) {
      const name = agent ?? EXPLORE_AGENT.name;
      const definition =
        agents.find((a) => a.name === name) ??
        (name === EXPLORE_AGENT.name ? EXPLORE_AGENT : undefined);

      if (!definition) {
        return failure(
          `Unknown agent: ${name}. Available: ${
            [EXPLORE_AGENT.name, ...agents.map((a) => a.name)].join(", ")
          }`
        );
      }

      resolved.push({ definition, task });
    }

    const parallel = await maxParallel();

    console.log(
      `[Forge] Running ${resolved.length} agents (max ${parallel} at once)`
    );

    const answers = await mapLimit(resolved, parallel, async (item) => {
      try {
        return await runSubagent(item.definition, item.task, { readOnly: true });
      } catch (error) {
        return `Agent failed: ${error instanceof Error ? error.message : String(error)}`;
      }
    });

    return success(
      answers
        .map((a, i) => `## ${i + 1}. ${resolved[i].definition.name}\n${a}`)
        .join("\n\n")
    );
  },
});
