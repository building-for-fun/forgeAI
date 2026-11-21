
import type OpenAI from "openai";

export type ToolStatus = "success" | "rejected" | "error";

export type ToolResult = {
  status: ToolStatus;
  message: string;
};

export type ToolAccess = "read" | "write" | "execute";

export type ToolArguments = Record<string, unknown>;

export interface ForgeTool {
  definition: OpenAI.Chat.ChatCompletionTool;
  access: ToolAccess;
  execute(args: ToolArguments): Promise<ToolResult>;
}

export function success(message: string): ToolResult {
  return { status: "success", message };
}

export function rejected(message: string): ToolResult {
  return { status: "rejected", message };
}

export function failure(message: string): ToolResult {
  return { status: "error", message };
}

export function requiredString(
  args: ToolArguments,
  key: string
): string {
  const value = args[key];

  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`Invalid or missing argument: ${key}`);
  }

  return value;
}

export function optionalString(
  args: ToolArguments,
  key: string,
  fallback: string
): string {
  const value = args[key];

  if (value === undefined) {
    return fallback;
  }

  if (typeof value !== "string") {
    throw new Error(`Invalid argument: ${key}`);
  }

  return value;
}
