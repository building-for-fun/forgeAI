
import { z } from "zod";

import {
  defineTool,
  failure,
} from "../types";

import { prepareFileEdit } from "./edit-file";

export const editFile = defineTool({
  name: "edit_file",

  description:
    "Replace one exact, unique text occurrence in an " +
    "existing project file. Reads the file, prepares a diff, " +
    "and requires user approval before applying the edit.",

  access: "write",

  affectedPath: ({ path }) => path,

  schema: z.strictObject({
    path: z.string().min(1).describe(
      "Relative path of the existing file"
    ),

    oldText: z.string().min(1).max(16_384).describe(
      "Exact existing text to replace, including whitespace"
    ),

    newText: z.string().max(16_384).describe(
      "Replacement text"
    ),
  }),

  prepare(args) {
    return prepareFileEdit(args);
  },

  // The registry must execute the prepared operation.
  // Direct execution is deliberately unsupported.
  async execute() {
    return failure(
      "edit_file requires preparation and approval"
    );
  },
});
