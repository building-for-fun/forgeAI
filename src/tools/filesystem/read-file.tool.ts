
import { z } from "zod";
import { defineTool, success } from "../types";
import { readFileTool } from "./read-file";

export const readFile = defineTool({
  name: "read_file",
  description:
    "Read a UTF-8 file inside the current project. Output is " +
    "truncated when long: use startLine/endLine to read a " +
    "specific range (returned with line numbers).",
  access: "read",

  schema: z.strictObject({
    path: z.string().min(1).describe(
      "Relative file path, e.g. src/index.ts"
    ),
    startLine: z.number().int().min(1).optional().describe(
      "First line to read (1-based)"
    ),
    endLine: z.number().int().min(1).optional().describe(
      "Last line to read (inclusive)"
    ),
    maxBytes: z.number().int().min(1).max(262144).optional().describe(
      "Reject files larger than this byte limit instead of reading them (optional)"
    ),
  }),

  async execute({ path, startLine, endLine, maxBytes }) {
    console.log(`[Forge] Reading: ${path}`);
    return success(await readFileTool(path, startLine, endLine, maxBytes));
  },
});
