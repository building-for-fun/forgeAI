import type { TodoItem } from "../tools/todo/store";
import type { ToolStatus } from "../tools/types";
import type { AgentProfile } from "../profiles";
import type { ContextTrace } from "./evidence";
import type { ChecklistVerification } from "./response-verification";

export type AgentEvent =
  | {
      type: "iteration.started";
      iteration: number;
      maxIterations: number;
    }
  | { type: "model.progress"; model: string; iteration: number; elapsedMs: number; receiving: boolean }
  | { type: "message.delta"; text: string }
  | { type: "message.end" }
  | { type: "notice"; text: string }
  | { type: "context.selected"; trace: ContextTrace }
  | { type: "response.verified"; verification: ChecklistVerification }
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
      finishReason?: string;
      truncated?: boolean;
    };

export type AgentEventHandler = (
  event: AgentEvent
) => void;

export type AgentSessionOptions = {
  onEvent?: AgentEventHandler;
  profile?: AgentProfile;
  maxTurns?: number;

  // When omitted, use all registered tools.
  // TUI will explicitly specify read-only tools.
  allowedTools?: readonly string[];

  // Extra instructions appended to the system prompt (SDK/headless).
  appendSystemPrompt?: string;

  // Subagents must not reset the parent's live checklist.
  subagent?: boolean;
};
