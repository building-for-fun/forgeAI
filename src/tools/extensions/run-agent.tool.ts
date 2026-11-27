import { z } from "zod";

import { loadAgents } from "../../extensions/registry";
import { defineTool, failure, success } from "../types";
import { runSubagent } from "./subagent";

export const runAgent = defineTool({
  name: "run_agent",
  description:
    "Delegate a self-contained task to a custom agent (listed in the " +
    "system prompt). It works in a fresh context with its own tools " +
    "and returns only its final answer.",
  access: "write",

  schema: z.strictObject({
    agent: z.string().min(1).max(50).describe("Custom agent name"),
    task: z.string().min(1).max(2000).describe(
      "Complete task description; the agent sees nothing else"
    ),
  }),

  // Its own writes and commands still go through normal approvals.
  autoApprove: () => true,
  affectedPath: undefined,
  permissionKey: ({ agent }) => `run_agent: ${agent}`,
  preview: ({ agent, task }) => `Run agent "${agent}":\n\n${task}`,

  async execute({ agent, task }) {
    const agents = loadAgents();
    const definition = agents.find((a) => a.name === agent);

    if (!definition) {
      return failure(
        `Unknown agent: ${agent}. Available: ${
          agents.map((a) => a.name).join(", ") || "none"
        }`
      );
    }

    console.log(`[Forge] Running agent: ${definition.name}`);

    try {
      return success(await runSubagent(definition, task));
    } catch (error) {
      return failure(
        `Agent failed: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  },
});
