
import type { ForgeTool } from "../types";
import {
  success,
  requiredString,
  optionalString,
} from "../types";
import { searchFilesTool } from "../search-files";

export const searchFiles: ForgeTool = {
  access: "read",
  definition: {
    type: "function",
    function: {
      name: "search_files",
      description:
        "Search project files for exact text. " +
        "Returns matching filenames, line numbers and content.",
      parameters: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description: "Exact text to search for",
          },
          directory: {
            type: "string",
            description: "Optional relative search directory",
          },
        },
        required: ["query"],
        additionalProperties: false,
      },
    },
  },

  async execute(args) {
    const query = requiredString(args, "query");
    const directory = optionalString(args, "directory", ".");

    console.log(`[Forge] Searching: ${query}`);

    return success(await searchFilesTool(query, directory));
  },
};
