
import { z } from "zod";

import { defineTool, success } from "../types";
import { createFileTool } from "./create-file";

export const createFile = defineTool({
  name: "create_file",
  description:
    "Create a new file inside the repository. " +
    "Requires explicit user approval. " +
    "Never overwrites existing files.",
  access: "write",

  affectedPath: ({ path }) => path,

  schema: z.strictObject({
    path: z.string().min(1).describe(
      "Relative path of the new file"
    ),
    content: z.string().describe(
      "Complete UTF-8 content of the new file"
    ),
  }),

  preview({ path, content }) {
    return [
      `Proposed new file: ${path}`,
      "",
      "--- /dev/null",
      `+++ b/${path}`,
      "@@ New file @@",
      ...content.split("\n").map((line) => `+${line}`),
    ].join("\n");
  },

  async execute({ path, content }) {
    const result = await createFileTool(path, content);
    return success(result);
  },
});
