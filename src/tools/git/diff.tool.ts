
import { z } from "zod";
import { defineTool, success } from "../types";
import { gitDiffTool } from "./git-diff";

export const gitDiff = defineTool({
  name: "git_diff",
  description: "Inspect staged or unstaged Git changes.",
  access: "read",

  schema: z.strictObject({
    mode: z.enum(["staged", "unstaged"]).describe(
      "Which Git changes to inspect"
    ),
  }),

  async execute({ mode }) {
    console.log(`[Forge] Inspecting ${mode} changes`);
    return success(await gitDiffTool(mode));
  },
});
