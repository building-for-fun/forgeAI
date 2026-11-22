
import type { ForgeTool } from "../types";
import { success, requiredString } from "../types";
import { gitDiffTool } from "../git-diff";

export const gitDiff: ForgeTool = {
  access: "read",
  definition: {
    type: "function",
    function: {
      name: "git_diff",
      description:
        "Inspect staged or unstaged Git changes. " +
        "Use this before modifying existing code.",
      parameters: {
        type: "object",
        properties: {
          mode: {
            type: "string",
            enum: ["staged", "unstaged"],
            description: "Which changes to inspect",
          },
        },
        required: ["mode"],
        additionalProperties: false,
      },
    },
  },

  async execute(args) {
    const mode = requiredString(args, "mode");

    if (mode !== "staged" && mode !== "unstaged") {
      throw new Error("Invalid git_diff mode");
    }

    console.log(`[Forge] Inspecting ${mode} changes`);

    return success(await gitDiffTool(mode));
  },
};
