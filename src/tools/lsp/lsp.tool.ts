import { z } from "zod";

import { failure, defineTool, success } from "../types";
import { lspQuery } from "../../lsp/manager";

export const lsp = defineTool({
  name: "lsp",
  description:
    "Code intelligence from a language server: go to a symbol's definition, find all references, " +
    "get its type/docs (hover), list a file's symbols, or search symbols across the project. " +
    "More accurate than text search for refactors. Lines and characters are 1-based.",
  access: "read",

  schema: z.strictObject({
    action: z
      .enum(["definition", "references", "hover", "symbols", "workspace_symbols"])
      .describe("What to ask the language server"),
    path: z.string().min(1).optional().describe(
      "Relative file path. Required except for workspace_symbols."
    ),
    line: z.number().int().min(1).optional().describe(
      "1-based line of the symbol. Required for definition, references and hover."
    ),
    character: z.number().int().min(1).optional().describe(
      "1-based column of the symbol. Required for definition, references and hover."
    ),
    query: z.string().optional().describe("Symbol name to search for (workspace_symbols)"),
  }),

  async execute(args) {
    console.log(`[Forge] LSP ${args.action}${args.path ? `: ${args.path}` : ""}`);

    try {
      return success(await lspQuery(args));
    } catch (error) {
      return failure(error instanceof Error ? error.message : String(error));
    }
  },
});
