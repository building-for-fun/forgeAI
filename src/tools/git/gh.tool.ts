import { z } from "zod";

import { defineTool, failure, success } from "../types";
import { currentBranch, defaultBranches, run } from "./run";

// Read-only GitHub queries map to fixed argument lists, so the model
// cannot inject flags or run other gh subcommands.
const QUERIES = {
  pr_list: (_n?: number, limit = 20) => ["pr", "list", "--limit", String(limit)],
  pr_view: (n?: number) => ["pr", "view", ...(n ? [String(n)] : []), "--comments"],
  pr_checks: (n?: number) => ["pr", "checks", ...(n ? [String(n)] : [])],
  pr_diff: (n?: number) => ["pr", "diff", ...(n ? [String(n)] : []), "--color", "never"],
  issue_list: (_n?: number, limit = 20) => ["issue", "list", "--limit", String(limit)],
  issue_view: (n?: number) => ["issue", "view", String(n), "--comments"],
  run_list: (_n?: number, limit = 10) => ["run", "list", "--limit", String(limit)],
} as const;

type Query = keyof typeof QUERIES;

export const ghView = defineTool({
  name: "gh_view",

  description:
    "Read GitHub data with the gh CLI: pull requests, issues, checks and " +
    "workflow runs for the current repository. Read-only.",

  access: "read",

  schema: z.strictObject({
    query: z.enum(Object.keys(QUERIES) as [Query, ...Query[]]).describe(
      "pr_list, pr_view, pr_checks, pr_diff, issue_list, issue_view or run_list"
    ),
    number: z.number().int().positive().optional().describe(
      "PR or issue number (defaults to the current branch's PR; required for issue_view)"
    ),
    limit: z.number().int().min(1).max(50).optional().describe("Max rows for list queries"),
  }),

  async execute({ query, number, limit }) {
    if (query === "issue_view" && !number) {
      return failure("issue_view requires a number");
    }

    const result = await run("gh", QUERIES[query](number, limit));

    return result.ok ? success(result.output || "(no results)") : failure(result.output);
  },
});

export const ghPrCreate = defineTool({
  name: "gh_pr_create",

  description:
    "Open a pull request for the current branch with the gh CLI. The branch " +
    "must already be pushed (use git_push). Asks the user for approval.",

  access: "write",

  schema: z.strictObject({
    title: z.string().min(3).max(200).describe("Pull request title"),
    body: z.string().max(8_000).describe("Pull request description in Markdown"),
    base: z.string().min(1).max(100).optional().describe("Target branch; defaults to the repo default branch"),
    draft: z.boolean().optional().describe("Open as a draft"),
  }),

  async prepare({ title, body, base, draft }) {
    const branch = await currentBranch();

    if (!branch) throw new Error("Detached HEAD: switch to a branch first");

    if ((await defaultBranches()).has(branch)) {
      throw new Error(`Cannot open a PR from the default branch (${branch})`);
    }

    if (base?.startsWith("-")) throw new Error("Invalid base branch");

    const remote = await run("git", ["ls-remote", "--exit-code", "--heads", "origin", branch]);

    if (!remote.ok) {
      throw new Error(`Branch ${branch} is not on origin; run git_push first`);
    }

    return {
      preview:
        `Open ${draft ? "draft " : ""}pull request\n` +
        `  ${branch} -> ${base ?? "(default branch)"}\n\n${title}\n\n${body || "(no description)"}`,

      async apply() {
        const args = ["pr", "create", "--title", title, "--body", body, "--head", branch];

        if (base) args.push("--base", base);
        if (draft) args.push("--draft");

        const result = await run("gh", args, 60_000);

        return result.ok ? success(result.output) : failure(result.output);
      },
    };
  },

  async execute() {
    return failure("gh_pr_create requires preparation");
  },
});
