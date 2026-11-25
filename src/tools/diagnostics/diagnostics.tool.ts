import { z } from "zod";

import { resolveProjectRoot } from "../../permissions/trust";
import { defineTool, failure, success } from "../types";
import { runDiagnostics } from "./diagnostics";

export const diagnostics = defineTool({
  name: "diagnostics",

  description:
    "Run the project's type checker or compiler (tsc, go vet, or python " +
    "syntax check) and return concise errors as file:line message. Use " +
    "after editing code. Read-only.",

  access: "read",

  schema: z.strictObject({
    path: z.string().min(1).max(300).optional().describe(
      "Relative file or directory to report on; defaults to the whole project"
    ),
  }),

  async execute({ path }) {
    if (path && (path.startsWith("/") || path.startsWith("-") || path.split(/[/\\]/).includes(".."))) {
      return failure("path must be relative and inside the project");
    }

    console.log(`[Forge] Running diagnostics${path ? ` for ${path}` : ""}`);

    return success(await runDiagnostics(resolveProjectRoot(), path));
  },
});
