
import type { ForgeTool } from "../types";
import { success, requiredString } from "../types";
import { listFilesTool } from "../list-files";

export const listFiles: ForgeTool = {
  access: "read",
  definition: {
    type: "function",
    function: {
      name: "list_files",
      description:
        "List files recursively in a project directory. " +
        "Use this to discover filenames.",
      parameters: {
        type: "object",
        properties: {
          directory: {
            type: "string",
            description: "Relative directory path, such as src or .",
          },
        },
        required: ["directory"],
        additionalProperties: false,
      },
    },
  },

  async execute(args) {
    const directory = requiredString(args, "directory");

    console.log(`[Forge] Listing: ${directory}`);

    return success(await listFilesTool(directory));
  },
};
