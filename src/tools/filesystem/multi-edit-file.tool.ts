import { z } from "zod";

import { defineTool, failure } from "../types";

import { prepareFileEdits } from "./edit-file";

export const multiEditFile = defineTool({
  name: "multi_edit_file",

  description:
    "Apply several exact text replacements to one existing file in a " +
    "single approval. Edits run in order, each against the result of " +
    "the previous one, and each oldText must be unique at that point. " +
    "If any edit fails, nothing is written. Prefer this over repeated " +
    "edit_file calls on the same file.",

  access: "write",

  affectedPath: ({ path }) => path,

  schema: z.strictObject({
    path: z.string().min(1).describe(
      "Relative path of the existing file"
    ),

    edits: z
      .array(
        z.strictObject({
          oldText: z.string().min(1).max(16_384).describe(
            "Exact existing text to replace, including whitespace"
          ),
          newText: z.string().max(16_384).describe("Replacement text"),
        })
      )
      .min(1)
      .max(20)
      .describe("Ordered list of replacements to apply"),
  }),

  prepare(args) {
    return prepareFileEdits(args);
  },

  async execute() {
    return failure(
      "multi_edit_file requires preparation and approval"
    );
  },
});
