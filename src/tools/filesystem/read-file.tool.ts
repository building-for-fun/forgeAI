
import { z } from "zod";
import { defineTool, success } from "../types";
import { readFileTool } from "./read-file";

export const readFile = defineTool({
  name: "read_file",
  description: "Read a UTF-8 file inside the current project.",
  access: "read",

  schema: z.strictObject({
    path: z.string().min(1).describe(
      "Relative file path, e.g. src/index.ts"
    ),
  }),

  async execute({ path }) {
    console.log(`[Forge] Reading: ${path}`);
    return success(await readFileTool(path));
  },
});
