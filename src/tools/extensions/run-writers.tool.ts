import { z } from "zod";

import { defineTool, failure, success } from "../types";
import { forcedParallel, maxParallel } from "./run-agents.tool";
import { cleanupBranches, runInWorktrees } from "./worktree-agents";

const MAX_TASKS = 4;

export const runWriters = defineTool({
  name: "run_writers",
  description:
    "Run several independent tasks that EDIT files in parallel. Each agent " +
    "works in its own git worktree and branch; branches that changed files " +
    "are merged back afterwards. Use only for tasks touching different " +
    "files, in a git repo with a clean working tree. For research use run_agents.",
  access: "write",

  schema: z.strictObject({
    tasks: z
      .array(
        z.string().min(1).max(2000).describe(
          "Complete task description; the agent sees nothing else"
        )
      )
      .min(1)
      .max(MAX_TASKS)
      .describe(`Independent editing tasks (max ${MAX_TASKS})`),
  }),

  autoApprove: () => false,
  permissionKey: ({ tasks }) => `run_writers: ${tasks.length}`,
  preview: ({ tasks }) =>
    `Run ${tasks.length} editing agents in separate git worktrees, then merge:\n` +
    tasks.map((t, i) => `${i + 1}. ${t}`).join("\n"),

  async execute({ tasks }) {
    if (process.env.FORGE_WRITER_CHILD) {
      return failure("run_writers cannot be nested inside a writer agent.");
    }

    try {
      const limit = forcedParallel() ?? (await maxParallel());
      const outcomes = await runInWorktrees(process.cwd(), tasks, limit);

      await cleanupBranches(process.cwd(), outcomes);

      const text = outcomes
        .map(
          (o, i) =>
            `## ${i + 1}. ${o.status.toUpperCase()}${
              o.status === "merged" || o.status === "unchanged" ? "" : ` (branch ${o.branch})`
            }\n${o.detail ? `${o.detail}\n` : ""}${o.answer}`
        )
        .join("\n\n");

      return outcomes.some((o) => o.status === "failed" || o.status === "conflict")
        ? failure(`Some agents did not land cleanly.\n\n${text}`)
        : success(text);
    } catch (error) {
      return failure(error instanceof Error ? error.message : String(error));
    }
  },
});
