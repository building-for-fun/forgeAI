import { z } from "zod";
import { defineTool, success } from "../types";
import { globFilesTool } from "./glob-files";

export const globFiles = defineTool({
  name: "glob_files",
  description:
    "Find files by glob pattern, such as **/*.ts or src/**/*.test.ts. Faster than list_files for locating files.",
  access: "read",

  schema: z.strictObject({
    pattern: z.string().min(1).describe(
      "Relative glob pattern, such as **/*.ts or src/**/*.tool.ts"
    ),
    directory: z.string().min(1).optional().describe(
      "Relative directory to search from. Defaults to the project root."
    ),
  }),

  async execute({ pattern, directory }) {
    console.log(`[Forge] Globbing: ${pattern}`);
    return success(await globFilesTool(pattern, directory));
  },
});
