
import { z } from "zod";
import { defineTool, success } from "../types";
import { listFilesTool } from "./list-files";

export const listFiles = defineTool({
  name: "list_files",
  description: "List project files recursively.",
  access: "read",

  schema: z.strictObject({
    directory: z.string().min(1).describe(
      "Relative directory path, such as src or ."
    ),
  }),

  async execute({ directory }) {
    console.log(`[Forge] Listing: ${directory}`);
    return success(await listFilesTool(directory));
  },
});
