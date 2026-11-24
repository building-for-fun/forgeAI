
import { existsSync, readFileSync } from "node:fs";

import { AgentSession } from "./session/agent-session";
import type { AgentSessionOptions } from "./session/events";

const REPOSITORY_INSPECTION_RULES = `
Repository inspection rules:

- When the user asks about existing code, inspect the relevant
  repository files using available tools.
- Search results may locate a file, but they do not establish
  the full implementation of that file.
- If implementation details are needed, use read_file.
- When a follow-up refers to "it", "its", or "that method",
  use previous conversation context to identify the referent.
- Do not ask permission before ordinary authorized read-only
  repository inspection.
- Never invent source code, function behavior, or tool results.
- If a tool fails, explain the failure instead of pretending
  the operation succeeded.
`;

const TOOL_USAGE_RULES = `
When answering questions about repository code:

- Use tools to inspect relevant source files before explaining
  their implementation.
- If a previous tool result only revealed a file path or search
  match, read the file when implementation details are needed.
- Do not ask the user for permission to perform ordinary,
  authorized read-only inspections.
- Do not claim source code is unavailable when a relevant
  read-only tool can retrieve it.
- Distinguish confirmed code behavior from assumptions.
`;

// Keep your existing SYSTEM_PROMPT text here.
// Replace this example with the prompt from your
// current agent.ts so no existing behavior is lost.
const SYSTEM_PROMPT = `
You are Forge, a local AI coding assistant.

Use available tools when inspecting repository contents.
Do not invent file contents or tool results.

Respect user approval decisions.
Never claim a rejected operation succeeded.
Never claim to have run a tool unless it ran.

Prefer concise, technically accurate responses.
${TOOL_USAGE_RULES}
`;

const WORKFLOW_RULES = `
Working style:

- Be proactive. Carry the task through to completion instead of
  stopping to ask which option to take; make a reasonable choice
  and state it.
- Explore first: use list_files and search_files to find the
  relevant code, then read_file before changing anything.
- For multi-step work, state a short numbered plan, then execute it.
- After editing code, verify: run_command "npm run typecheck"
  (and tests if relevant). If it fails, read the error, fix it,
  and run it again.
- Only ask the user when the request is truly ambiguous or a
  destructive action needs confirmation.
- When done, summarize what changed and what you verified.
`;

const INSTRUCTION_FILES = [
  "AGENTS.md",
  ".github/copilot-instructions.md",
  "CLAUDE.md",
];

const MAX_INSTRUCTION_CHARS = 3_000;

// Project conventions the model should follow, if the repo has any.
function loadProjectInstructions(): string {
  for (const file of INSTRUCTION_FILES) {
    if (!existsSync(file)) {
      continue;
    }

    try {
      const text = readFileSync(file, "utf8").trim();

      if (text) {
        return (
          `\nProject instructions (${file}):\n` +
          text.slice(0, MAX_INSTRUCTION_CHARS)
        );
      }
    } catch {
      // Unreadable instructions are optional.
    }
  }

  return "";
}

export function createAgentSession(
  options: AgentSessionOptions = {}
): AgentSession {
  return new AgentSession(
    SYSTEM_PROMPT +
      "\n" +
      REPOSITORY_INSPECTION_RULES +
      WORKFLOW_RULES +
      loadProjectInstructions(),
    options
  );
}

// Backward-compatible one-shot entry point.
// Existing imports of runAgent() keep working.
export async function runAgent(
  task: string
): Promise<string> {
  const session = createAgentSession();
  return session.send(task);
}
