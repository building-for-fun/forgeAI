import { z } from "zod";

import { defineTool, failure } from "../types";
import { prepareLspRename } from "../../lsp/rename";

export const lspRename = defineTool({
  name: "lsp_rename",
  description:
    "Rename a symbol everywhere using the language server (all files, all references). " +
    "Safer than text replacement for refactors. Shows a diff and requires approval. " +
    "Lines and characters are 1-based.",
  access: "write",

  schema: z.strictObject({
    path: z.string().min(1).describe("Relative path of the file containing the symbol"),
    line: z.number().int().min(1).describe("1-based line of the symbol"),
    character: z.number().int().min(1).describe("1-based column of the symbol"),
    newName: z.string().min(1).max(200).describe("The new symbol name"),
  }),

  async prepare(args) {
    console.log(`[Forge] LSP rename: ${args.path}:${args.line}:${args.character} -> ${args.newName}`);
    return prepareLspRename(args);
  },

  async execute() {
    return failure("lsp_rename requires preparation and approval");
  },
});
