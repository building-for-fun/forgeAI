
import { z } from "zod";
import {
  defineTool,
  success,
  rejected,
} from "../types";
import { createFileTool } from "./create-file";

export const createFile = defineTool({
  name: "create_file",
  description:
    "Propose creating a new file. " +
    "Requires explicit user approval. " +
    "Never overwrites existing files.",
  access: "write",

  schema: z.strictObject({
    path: z.string().min(1).describe(
      "Relative path of the new file"
    ),
    content: z.string().max(16_384).describe(
      "Complete UTF-8 content of the new file"
    ),
  }),

  async execute({ path, content }) {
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
});
