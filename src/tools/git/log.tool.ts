import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { z } from "zod";

import { defineTool, failure, success } from "../types";

const execFileAsync = promisify(execFile);

export const gitLog = defineTool({
  name: "git_log",
  description:
    "Show recent commits (hash, date, author, subject), optionally " +
    "for one file.",
  access: "read",

  schema: z.strictObject({
    limit: z.number().int().min(1).max(30).optional(),
    path: z.string().min(1).max(300).optional().describe(
      "Limit history to this file"
    ),
  }),

  async execute({ limit = 10, path }) {
    if (path && (path.startsWith("-") || path.includes(".."))) {
      return failure("Invalid path");
    }

    try {
      const { stdout } = await execFileAsync(
        "git",
        [
          "--no-optional-locks",
          "log",
          `-n${limit}`,
          "--date=short",
          "--pretty=format:%h %ad %an  %s",
          ...(path ? ["--", path] : []),
        ],
        { cwd: process.cwd(), timeout: 10_000, maxBuffer: 128 * 1024 }
      );

      return success(stdout.trim() || "No commits found");
    } catch (error) {
      return failure(
        error instanceof Error ? error.message : String(error)
      );
    }
  },
});
