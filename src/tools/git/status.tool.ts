
import type { ForgeTool } from "../types";
import { success } from "../types";
import { gitStatusTool } from "../git-status";

export const gitStatus: ForgeTool = {
  access: "read",
  definition: {
    type: "function",
    function: {
      name: "git_status",
      description:
        "Inspect the Git repository root, current branch, " +
        "HEAD commit and working-tree changes.",
      parameters: {
        type: "object",
        properties: {},
        required: [],
        additionalProperties: false,
      },
    },
  },

  async execute() {
    console.log("[Forge] Checking Git status");

    return success(await gitStatusTool());
  },
};
