import { z } from "zod";

import { defineTool, failure, success } from "../types";
import { deleteFileTool, resolveDeletable } from "./delete-file";

export const deleteFile = defineTool({
  name: "delete_file",
  description:
    "Delete one regular file inside the repository. Requires user " +
    "approval. Cannot delete directories or dotfiles.",
  access: "write",

  affectedPath: ({ path }) => path,

  schema: z.strictObject({
    path: z.string().min(1).describe("Relative path of the file"),
  }),

  async prepare({ path }) {
    await resolveDeletable(path);

    return {
      preview: `Delete file:\n\n  ${path}`,
      async apply() {
        try {
          return success(await deleteFileTool(path));
        } catch (error) {
          return failure(
            error instanceof Error ? error.message : String(error)
          );
        }
      },
    };
  },

  async execute() {
    return failure("delete_file requires preparation");
  },
});
