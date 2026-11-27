import { z } from "zod";
import { renderRepoMap } from "../../repomap";
import { defineTool, success } from "../types";

const TOOL_BUDGET = 6000;

export const repoMap = defineTool({
  name: "repo_map",
  description:
    "Overview of the project's source files and their top-level functions, classes and types, ranked by how widely a file is imported. Use it first to locate code instead of listing directories. Pass a query to focus on a topic.",
  access: "read",

  schema: z.strictObject({
    query: z
      .string()
      .min(1)
      .optional()
      .describe("Keywords to focus on, such as 'permission approval'. Only matching files are shown."),
    path: z
      .string()
      .min(1)
      .optional()
      .describe("Relative directory or file to restrict the map to, such as src/tools."),
  }),

  async execute({ query, path }) {
    console.log("[Forge] Building repo map");
    const map = renderRepoMap(process.cwd(), TOOL_BUDGET, { query, path });

    return success(map || "No matching source files found.");
  },
});
