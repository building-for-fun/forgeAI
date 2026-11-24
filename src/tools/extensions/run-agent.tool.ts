import { z } from "zod";

import {
  loadAgents,
  resolveAgentTools,
} from "../../extensions/registry";
import { defineTool, failure, success } from "../types";

const MAX_RESULT_CHARS = 3_000;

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

    // Imported lazily: the agent module depends on the tool registry.
    const { toolRegistry } = await import("../index");
    const { AgentSession } = await import("../../session/agent-session");

    const allowed = resolveAgentTools(
      definition.tools,
      toolRegistry.getNames()
    );

    const session = new AgentSession(
      `You are the "${definition.name}" agent working in this repository.\n` +
        "Complete the task, then reply with a concise final answer.\n\n" +
        definition.prompt,
      { allowedTools: allowed, subagent: true }
    );

    if (definition.model) {
      session.setModel(definition.model);
    }

    console.log(`[Forge] Running agent: ${definition.name}`);

    try {
      const answer = await session.send(task);
      return success(
        answer.length > MAX_RESULT_CHARS
          ? `${answer.slice(0, MAX_RESULT_CHARS)}\n[truncated]`
          : answer
      );
    } catch (error) {
      return failure(
        `Agent failed: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  },
});
