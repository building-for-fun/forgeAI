
import { loadCommands } from "../extensions/registry";

export type SlashCommand = {
  name: string;
  description: string;
};

export const SLASH_COMMANDS: readonly SlashCommand[] = [
  {
    name: "/help",
    description: "Show available commands",
  },
  {
    name: "/init",
    description: "Create or improve AGENTS.md for this repo",
  },
  {
    name: "/plan",
    description: "Plan mode: investigate and write a plan (read-only)",
  },
  {
    name: "/build",
    description: "Build mode: implement the plan and edit files",
  },
  {
    name: "/mcp",
    description: "List connected MCP servers and their tools",
  },
  {
    name: "/skills",
    description: "List available skills (/skill <name> [task] to run one)",
  },
  {
    name: "/agents",
    description: "List custom agents (/agent <name> <task> to run one)",
  },
  {
    name: "/image",
    description: "Attach the clipboard image (Ctrl+V) or a file: /image <path>; /image clear removes",
  },
  {
    name: "/theme",
    description: "Switch color theme: forest, midnight, light",
  },
  {
    name: "/setup",
    description: "Check the LLM server and model",
  },
  {
    name: "/compact",
    description: "Summarize older turns to free up context",
  },
  {
    name: "/sessions",
    description: "List saved sessions for this project",
  },
  {
    name: "/resume",
    description: "Resume a saved session (/resume or /resume <n>)",
  },
  {
    name: "/diff",
    description: "Show changes Forge made to files this session",
  },
  {
    name: "/rewind",
    description: "Go back to before an earlier prompt (/rewind, /rewind <n> [code|chat|both])",
  },
  {
    name: "/undo",
    description: "Undo Forge's most recent file change",
  },
  {
    name: "/rules",
    description: "Show permission rules (/rules check bash git push)",
  },
  {
    name: "/doctor",
    description: "Check your setup (model, config, sandbox, tools)",
  },
  {
    name: "/audit",
    description: "Show the audit log (/audit, /audit denied, /audit <n>)",
  },
  {
    name: "/trust",
    description: "Trust this project (AGENTS.md, remembered permissions)",
  },
  {
    name: "/yolo",
    description: "Toggle auto-approval of all edits and commands",
  },
  {
    name: "/permissions",
    description: "Show 'always allow' grants (/permissions clear)",
  },
  {
    name: "/status",
    description: "Show session statistics",
  },
  {
    name: "/tools",
    description: "List available agent tools",
  },
  {
    name: "/model",
    description: "Show/switch model (/model [plan|build] <name>)",
  },
  {
    name: "/copy",
    description: "Copy last response (/copy code: last code block)",
  },
  {
    name: "/clear",
    description: "Clear conversation history",
  },
  {
    name: "/exit",
    description: "Quit Forge",
  },
  {
    name: "/quit",
    description: "Quit Forge",
  },
];

export function findCommands(
  query: string
): SlashCommand[] {
  const value = query.trim().toLowerCase();

  if (!value.startsWith("/")) {
    return [];
  }

  const builtin = new Set(SLASH_COMMANDS.map((c) => c.name));
  const custom = loadCommands()
    .map((c) => ({ name: `/${c.name}`, description: c.description }))
    .filter((c) => !builtin.has(c.name));

  return [...SLASH_COMMANDS, ...custom].filter((command) =>
    command.name.startsWith(value)
  );
}
