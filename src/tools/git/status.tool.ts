
import { z } from "zod";
import { defineTool, success } from "../types";
import { gitStatusTool } from "./git-status";

export const gitStatus = defineTool({
  name: "git_status",
  description:
    "Inspect the current Git branch, HEAD commit " +
    "and working-tree changes.",
  access: "read",

  schema: z.strictObject({}),

  async execute() {
    console.log("[Forge] Checking Git status");
    return success(await gitStatusTool());
  },
});
