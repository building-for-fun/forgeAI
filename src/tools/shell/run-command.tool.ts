import { z } from "zod";

import { defineTool, failure, success } from "../types";
import {
  isSafeCommand,
  parseCommand,
  runCommandTool,
} from "./run-command";

export const runCommand = defineTool({
  name: "run_command",

  description:
    "Run one command in the project root (no shell, no pipes). " +
    "Use it to verify your work: `npm run typecheck`, `npm test`, " +
    "`git status`, `git diff` run immediately. Any other " +
    "command asks the user for approval first. Returns the " +
    "output and exit code; read failures and fix them.",

  access: "write",

  schema: z.strictObject({
    command: z.string().min(1).max(500).describe(
      "Single command, e.g. npm run typecheck"
    ),
  }),

  // "Always" applies to that exact command, never all commands.
  permissionKey: ({ command }) => `run_command: ${command.trim()}`,

  editable: {
    text: ({ command }) => command,
    withText: (_args, text) => ({ command: text.trim() }),
  },

  autoApprove({ command }) {
    try {
      return isSafeCommand(parseCommand(command));
    } catch {
      return false;
    }
  },

  async prepare({ command }) {
    const argv = parseCommand(command);

    return {
      preview: `Run command:\n\n  $ ${argv.join(" ")}\n\nin ${process.cwd()}`,
      async apply() {
        console.log(`[Forge] Running: ${argv.join(" ")}`);

        const result = await runCommandTool(
          argv,
          isSafeCommand(argv)
        );

        return result.ok
          ? success(result.message)
          : failure(result.message);
      },
    };
  },

  async execute() {
    return failure("run_command requires preparation");
  },
});
