
import { z } from "zod";
import { defineTool, success } from "../types";
import { searchFilesTool } from "./search-files";

export const searchFiles = defineTool({
  name: "search_files",
  description:
    "Search project files for exact text. " +
    "Returns matching paths, line numbers and content.",
  access: "read",

  schema: z.strictObject({
    query: z.string().min(1).max(200).describe(
      "Exact text to search for"
    ),
    directory: z.string().min(1).optional().describe(
      "Optional relative directory to search"
    ),
  }),

  async execute({ query, directory }) {
    const target = directory ?? ".";

    console.log(`[Forge] Searching: ${query}`);

    return success(await searchFilesTool(query, target));
  },
});
