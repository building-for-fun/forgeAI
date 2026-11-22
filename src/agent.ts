
import { AgentSession } from "./session/agent-session";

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

export function createAgentSession(): AgentSession {
  return new AgentSession(SYSTEM_PROMPT);
}

// Backward-compatible one-shot entry point.
// Existing imports of runAgent() keep working.
export async function runAgent(
  task: string
): Promise<string> {
  const session = createAgentSession();
  return session.send(task);
}
