import type { TodoItem } from "../tools/todo/store";
import type { ToolStatus } from "../tools/types";
import type { AgentProfile } from "../profiles";
import type { ContextTrace } from "./evidence";
import type { PermissionContextMode } from "./permission-context";
import type { CitationVerification } from "./citation-verification";
import type { ChecklistVerification } from "./response-verification";

import type { ModelProgress, ModelMetrics } from "./model-request";

export type AgentEvent =
  | {
      type: "iteration.started";
      iteration: number;
      maxIterations: number;
    }
  | ({ type: "model.progress"; model: string; iteration: number } & ModelProgress)
  | { type: "model.finished"; model: string; iteration: number; metrics: ModelMetrics }
  | { type: "message.delta"; text: string }
  | { type: "message.end" }
  | { type: "message.reset" }
  | { type: "notice"; text: string }
  | { type: "context.selected"; trace: ContextTrace }
  | { type: "response.verified"; verification: ChecklistVerification }
  | { type: "citations.verified"; verification: CitationVerification }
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
  // File-only UI sessions must not run the automatic command-based verify loop.
  verifyAfterEdits?: boolean;
  permissionContextMode?: PermissionContextMode;
  previousPermissionContextMode?: PermissionContextMode;

  // When omitted, use all registered tools.
  // TUI will explicitly specify read-only tools.
  allowedTools?: readonly string[];

  // Extra instructions appended to the system prompt (SDK/headless).
  appendSystemPrompt?: string;

  // Subagents must not reset the parent's live checklist.
  subagent?: boolean;
};
