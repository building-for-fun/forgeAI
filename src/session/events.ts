import type { TodoItem } from "../tools/todo/store";
import type { ToolStatus } from "../tools/types";
import type { AgentProfile } from "../profiles";
import type { ContextTrace } from "./evidence";

export type AgentEvent =
  | {
      type: "iteration.started";
      iteration: number;
      maxIterations: number;
    }
  | { type: "message.delta"; text: string }
  | { type: "message.end" }
  | { type: "notice"; text: string }
  | { type: "context.selected"; trace: ContextTrace }
  | { type: "todos.updated"; todos: readonly TodoItem[] }
  | {
      type: "tool.started";
      name: string;
    }
  | {
      type: "tool.completed";
      name: string;
      status: ToolStatus;
    }
  | {
      type: "turn.completed";
      content: string;
    };

export type AgentEventHandler = (
  event: AgentEvent
) => void;

export type AgentSessionOptions = {
  onEvent?: AgentEventHandler;
  profile?: AgentProfile;

  // When omitted, use all registered tools.
  // TUI will explicitly specify read-only tools.
  allowedTools?: readonly string[];

  // Extra instructions appended to the system prompt (SDK/headless).
  appendSystemPrompt?: string;

  // Subagents must not reset the parent's live checklist.
  subagent?: boolean;
};
