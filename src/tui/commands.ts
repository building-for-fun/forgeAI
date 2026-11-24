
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
    name: "/status",
    description: "Show session statistics",
  },
  {
    name: "/tools",
    description: "List available agent tools",
  },
  {
    name: "/model",
    description: "Show active model",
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

  return SLASH_COMMANDS.filter((command) =>
    command.name.startsWith(value)
  );
}
