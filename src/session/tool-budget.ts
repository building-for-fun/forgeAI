import type OpenAI from "openai";

type Tool = OpenAI.Chat.ChatCompletionTool;

// Optional tool groups, in the order they are dropped when tool schemas
// would crowd the request budget. A group is kept if the prompt mentions it.
const OPTIONAL_GROUPS: { names: RegExp; wanted: RegExp }[] = [
  {
    names: /^(gh_view|gh_pr_create|git_commit|git_branch|git_push)$/,
    wanted: /\b(commit|push|branch|pull request|prs?|github|gh|issues?|ci|checks?|workflow)\b/i,
  },
  {
    names: /^bg_/,
    wanted: /\b(server|watch|watcher|background|dev|serve|long[- ]running|logs?)\b/i,
  },
  {
    names: /^(run_(agents?|writers)|use_skill|web_fetch)$/,
    wanted: /\b(agent|sub-?agent|skills?|https?|url|docs?|documentation|web|fetch)\b/i,
  },
];

const size = (tools: Tool[]) => JSON.stringify(tools).length;
const nameOf = (tool: Tool) => (tool.type === "function" ? tool.function.name : "");

/**
 * Trims the advertised tools to `budgetChars`: first optional built-in
 * groups the prompt doesn't seem to need, then MCP tools from the end.
 */
export function fitTools(
  tools: Tool[],
  prompt: string,
  budgetChars: number
): { tools: Tool[]; dropped: string[] } {
  let kept = [...tools];
  const dropped: string[] = [];

  const drop = (predicate: (name: string) => boolean) => {
    for (const tool of kept.filter((t) => predicate(nameOf(t)))) {
      dropped.push(nameOf(tool));
    }

    kept = kept.filter((t) => !predicate(nameOf(t)));
  };

  for (const group of OPTIONAL_GROUPS) {
    if (size(kept) <= budgetChars) break;
    if (!group.wanted.test(prompt)) drop((name) => group.names.test(name));
  }

  while (size(kept) > budgetChars) {
    let last = -1;

    kept.forEach((tool, i) => {
      if (nameOf(tool).startsWith("mcp__")) last = i;
    });

    if (last < 0) break;

    dropped.push(nameOf(kept[last]));
    kept.splice(last, 1);
  }

  return { tools: kept, dropped };
}
