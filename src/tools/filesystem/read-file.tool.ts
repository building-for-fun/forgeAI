
import type { ForgeTool } from "../types";
import { success, requiredString } from "../types";
import { readFileTool } from "../read-file";

export const readFile: ForgeTool = {
  access: "read",
  definition: {
    type: "function",
    function: {
      name: "read_file",
      description: "Read a UTF-8 file inside the current project.",
      parameters: {
        type: "object",
        properties: {
          path: {
            type: "string",
            description: "Relative file path, e.g. src/index.ts",
          },
        },
        required: ["path"],
        additionalProperties: false,
      },
    },
  },

  async execute(args) {
    const path = requiredString(args, "path");

    console.log(`[Forge] Reading: ${path}`);

    return success(await readFileTool(path));
  },
};
