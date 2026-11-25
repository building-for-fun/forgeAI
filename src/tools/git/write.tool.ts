import { z } from "zod";

import { defineTool, failure, success } from "../types";
import {
  currentBranch,
  defaultBranches,
  expandChangedFiles,
  mustRun,
  run,
  validatePaths,
} from "./run";

const MAX_MESSAGE_CHARS = 4_000;

export const gitCommit = defineTool({
  name: "git_commit",

  description:
    "Create a Git commit. Pass files to stage and commit exactly those; " +
    "omit files to commit what is already staged. Shows the changes and " +
    "asks the user for approval. Never amends, skips hooks, or pushes.",

  access: "write",

  schema: z.strictObject({
    message: z.string().min(3).max(MAX_MESSAGE_CHARS).describe(
      "Commit message: short summary line, optional body after a blank line"
    ),
    files: z.array(z.string().min(1).max(300)).max(100).optional().describe(
      "Relative paths to stage and commit; omit to commit the staged changes"
    ),
  }),

  async prepare({ message, files: requested }) {
    if (requested?.length) validatePaths(requested);

    const files = requested?.length ? await expandChangedFiles(requested) : undefined;

    if (requested?.length && !files?.length) {
      throw new Error("Nothing to commit for those files");
    }
    const scope = files?.length ? ["--", ...files] : [];
    const staged = files?.length
      ? ""
      : await mustRun("git", ["diff", "--cached", "--stat", "--no-color"]);
    const pending = files?.length
      ? await mustRun("git", ["status", "--short", "--", ...files])
      : "";

    if (files?.length ? !pending : !staged) {
      throw new Error(
        files?.length
          ? "Nothing to commit for those files"
          : "Nothing is staged; pass files to stage and commit"
      );
    }

    const branch = await currentBranch();

    return {
      preview:
        `Commit on ${branch || "(detached HEAD)"}:\n\n${message}\n\n` +
        (files?.length ? `Stage and commit:\n${pending}` : `Staged changes:\n${staged}`),

      async apply() {
        if (files?.length) await mustRun("git", ["add", ...scope]);

        // Without files, a commit with pathspec would be wrong: use the index as is.
        const args = ["commit", "-m", message];

        if (files?.length) args.push("--only", ...scope);

        const result = await run("git", args, 120_000);

        return result.ok ? success(result.output) : failure(result.output);
      },
    };
  },

  async execute() {
    return failure("git_commit requires preparation");
  },
});

export const gitBranch = defineTool({
  name: "git_branch",

  description:
    "Create and switch to a new branch, or switch to an existing one. " +
    "Fails instead of discarding uncommitted changes.",

  access: "write",

  schema: z.strictObject({
    action: z.enum(["create", "switch"]).describe("create a new branch or switch to an existing one"),
    name: z.string().min(1).max(100).describe("Branch name"),
  }),

  async prepare({ action, name }) {
    if (name.startsWith("-")) throw new Error("Invalid branch name");

    await mustRun("git", ["check-ref-format", "--branch", name]);

    const from = (await currentBranch()) || "(detached HEAD)";

    return {
      preview: `${action === "create" ? "Create and switch to" : "Switch to"} branch ${name} (currently on ${from})`,

      async apply() {
        const result = await run("git", [
          "switch",
          ...(action === "create" ? ["-c"] : []),
          name,
        ]);

        return result.ok ? success(result.output || `On branch ${name}`) : failure(result.output);
      },
    };
  },

  async execute() {
    return failure("git_branch requires preparation");
  },
});

export const gitPush = defineTool({
  name: "git_push",

  description:
    "Push the current branch to origin (sets upstream). Refuses the " +
    "default branch (main/master) and never force-pushes.",

  access: "write",

  schema: z.strictObject({}),

  async prepare() {
    const branch = await currentBranch();

    if (!branch) throw new Error("Detached HEAD: switch to a branch first");

    if ((await defaultBranches()).has(branch)) {
      throw new Error(`Refusing to push the default branch (${branch}); work on a feature branch`);
    }

    const unpushed = await run("git", ["log", "--oneline", "@{upstream}..HEAD"]);
    const commits = unpushed.ok ? unpushed.output : (await run("git", ["log", "--oneline", "-5"])).output;

    return {
      preview: `Push branch ${branch} to origin:\n\n${commits || "(no new commits)"}`,

      async apply() {
        const result = await run("git", ["push", "--set-upstream", "origin", branch], 120_000);

        return result.ok ? success(result.output || `Pushed ${branch}`) : failure(result.output);
      },
    };
  },

  async execute() {
    return failure("git_push requires preparation");
  },
});
