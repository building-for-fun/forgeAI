import type { Message, ToolDefinition } from "./context";
import type { WritePolicy } from "../permissions/manager";

export type PermissionContextMode = "chat-only" | "read-only" | "edit" | "auto";
export type PermissionContextTrace = {
  current: PermissionContextMode;
  previous: PermissionContextMode | "unknown";
  suppressedRefusals: number;
  correctiveRetry: boolean;
};

export function knownPermissionMode(value: unknown): PermissionContextMode | undefined {
  return value === "chat-only" || value === "read-only" || value === "edit" || value === "auto" ? value : undefined;
}

const readTools = ["read_file", "list_files", "glob_files", "search_files"];
const writeTools = ["create_file", "edit_file", "multi_edit_file"];

/** Recognize the scoped SDK/desktop configurations, not arbitrary CLI policies.
 * This metadata never grants a capability or bypasses the tool registry. */
export function scopedPermissionMode(allowed: readonly string[] | undefined, policy?: WritePolicy): PermissionContextMode | undefined {
  if (!allowed) return undefined;
  if (!allowed.length && !policy) return "chat-only";
  if (policy && allowed.every(t => [...readTools, ...writeTools].includes(t))) {
    return policy === "review" ? "edit" : "auto";
  }
  if (!policy && allowed.length === readTools.length && readTools.every(t => allowed.includes(t))) return "read-only";
  return undefined;
}

export function offeredFileWrites(tools: readonly ToolDefinition[]): string[] {
  return tools.flatMap(t => t.type === "function" && writeTools.includes(t.function.name) ? [t.function.name] : []);
}

export function staleReadOnlyRefusal(text: string): boolean {
  return /\bread[- ]only\b/i.test(text) &&
    /\b(?:cannot|can't|unable to|not allowed to|only (?:read|inspect)|do not have|don't have)\b/i.test(text);
}

/** Suppress only repeated, tool-free refusals based on obsolete capability,
 * never prior tool results, approvals, or unrelated conversation turns. */
export function projectPermissionHistory(turns: readonly Message[][], prompt: string, writes: readonly string[]) {
  const history = writes.length ? turns.filter(turn => !(
    turn.length === 2 &&
    turn[0].role === "user" && turn[0].content === prompt &&
    turn[1].role === "assistant" && !turn[1].tool_calls?.length &&
    !turn[1].function_call && typeof turn[1].content === "string" &&
    staleReadOnlyRefusal(turn[1].content)
  )) : [...turns];
  return { history, suppressedRefusals: turns.length - history.length };
}

/** Put current runtime state near the current request, after conversation
 * history. Only actual offered tools count, including on a final-only pass. */
export function permissionTurn(turn: readonly Message[], current: PermissionContextMode, previous: PermissionContextMode | "unknown", tools: readonly ToolDefinition[], correctiveRetry: boolean): Message[] {
  if (turn[0]?.role !== "user" || typeof turn[0].content !== "string") return [...turn];
  const names = tools.flatMap(t => t.type === "function" ? [t.function.name] : []);
  const writes = offeredFileWrites(tools);
  const state = writes.length
    ? "File edits are available now. For an explicit file creation request, use create_file if offered; for an existing file, read it and use the offered edit tool. The registry handles approval and may deny the call. Never claim success before a successful tool result."
    : "No file-writing tools are offered in this model call. Do not attempt new changes. Report earlier changes only if established by successful tool results.";
  const review = current === "edit" && writes.length
    ? " Edit · ask uses a native approval dialog for EVERY file write, including after earlier approvals. For a requested edit, submit the proposed changes through the file tool: it prepares the real diff and pauses for Approve/Reject before any write. Do not ask the user to type yes in chat instead. If the user requests only a draft or explicitly forbids a tool call, provide the draft without calling a write tool. Prior approvals and chat messages do not authorize the next write."
    : "";
  const retry = correctiveRetry && writes.length
    ? " Your previous reply incorrectly described this turn as read-only. Re-evaluate the original request using the available tools instead of repeating that refusal."
    : "";
  const note = `[Forge runtime context — current permission: ${current}; previous turn: ${previous}. Offered tools for this call: ${names.join(", ") || "none"}. ${state}${review} Prior assistant messages describe earlier turns, not current permission.${retry}]`;
  return [{...turn[0], content: turn[0].content + "\n\n" + note}, ...turn.slice(1)];
}

function explicitFileChange(prompt: string): boolean {
  return /^(?:please\s+)?(?:create|write|edit|modify|update|change|add|replace)\b/i.test(prompt.trim()) &&
    /\bfiles?\b|\b[\w.-]+\.[a-z0-9]{1,12}\b/i.test(prompt) &&
    !/\b(?:preview[- ]only|draft[- ]only|only (?:show|draft|preview|describe|explain|suggest)|(?:do not|don't|never) (?:call|invoke|use) (?:a |the )?(?:write |edit )?tools?|(?:do not|don't) (?:edit|modify|write|change|apply|create)|without (?:editing|modifying|writing|changing|applying|creating))\b/i.test(prompt);
}

/** Only retry a clear edit request after a contradictory, tool-free refusal.
 * Never retry a rejection, actual tool call, or read-only request. */
export function shouldRetryPermissionRefusal(prompt: string, answer: string, writes: readonly string[]): boolean {
  return writes.length > 0 && explicitFileChange(prompt) && staleReadOnlyRefusal(answer);
}

/** A chat confirmation cannot substitute for native per-operation review. */
export function shouldRetryChatConfirmation(prompt: string, answer: string, writes: readonly string[]): boolean {
  return writes.length > 0 && explicitFileChange(prompt) &&
    /\b(?:please confirm (?:if |whether |that |you |the )|(?:would|do) you (?:like|want) me to (?:proceed|apply|make|perform|update|edit)|(?:shall|should) I (?:proceed|apply|make|perform|update|edit)|let me know if you(?:'d| would) like me to (?:proceed|apply|make|update|edit))\b/i.test(answer);
}
