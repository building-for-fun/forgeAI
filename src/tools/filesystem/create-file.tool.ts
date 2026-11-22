
import type { ForgeTool } from "../types";
import {
  success,
  rejected,
  requiredString,
} from "../types";
import { createFileTool } from "../create-file";

export const createFile: ForgeTool = {
  access: "write",
  definition: {
    type: "function",
    function: {
      name: "create_file",
      description:
        "Propose creating a new file in the repository. " +
        "Requires explicit approval and never overwrites files.",
      parameters: {
        type: "object",
        properties: {
          path: {
            type: "string",
            description: "Relative path for the new file",
          },
          content: {
            type: "string",
            description: "Complete UTF-8 file content",
          },
        },
        required: ["path", "content"],
        additionalProperties: false,
      },
    },
  },

  async execute(args) {
    const path = requiredString(args, "path");
    const content = args.content;

    // Empty files are valid, so content can be "".
    if (typeof content !== "string") {
      throw new Error("Invalid create_file content");
    }

    console.log(
      `[Forge] Requesting approval to create ${path}`
    );

    const result = await createFileTool(path, content);

    if (
      result.startsWith("Rejected by user:") ||
      result.startsWith("Rejected:")
    ) {
      return rejected(result);
    }

    if (!result.startsWith("Successfully created ")) {
      throw new Error(`Unexpected create_file result: ${result}`);
    }

    return success(result);
  },
};
