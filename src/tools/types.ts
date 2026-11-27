
import type OpenAI from "openai";
import { z } from "zod";

export type ToolStatus = "success" | "rejected" | "error";

export type ToolResult = {
  status: ToolStatus;
  message: string;
};

export type ToolAccess = "read" | "write" | "execute";

export interface ForgeTool {
  name: string;
  access: ToolAccess;
  definition: OpenAI.Chat.ChatCompletionTool;

  validate(input: unknown): ToolResult | null;
  run(input: unknown): Promise<ToolResult>;

  preview?: (input: unknown) => string;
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

type ToolConfig<T extends z.ZodObject<z.ZodRawShape>> = {
  name: string;
  description: string;
  access: ToolAccess;
  schema: T;
  execute(args: z.output<T>): Promise<ToolResult>;
  preview?: (args: z.output<T>) => string;
  prepare?: (
  args: z.output<T>
) => Promise<PreparedWrite>;
  // Write tools may skip the approval prompt for operations
  // that are known to be safe. Return false to ask the user.
  autoApprove?: (args: z.output<T>) => boolean;
  // File this write modifies; enables /diff and /undo.
  affectedPath?: (args: z.output<T>) => string | undefined;
  // Scope of an "always allow" grant. Defaults to the tool name.
  permissionKey?: (args: z.output<T>) => string;
  // Lets the user edit the proposed call (a command) before approving.
  editable?: {
    text: (args: z.output<T>) => string;
    withText: (args: z.output<T>, text: string) => z.input<T>;
  };
};

export function defineTool<
  T extends z.ZodObject<z.ZodRawShape>
>(config: ToolConfig<T>): ForgeTool {
  const parameters = z.toJSONSchema(config.schema, {
    target: "draft-7",
  });

  function parse(input: unknown) {
    return config.schema.safeParse(input);
  }

  function validationError(
    error: z.ZodError
  ): ToolResult {
    const details = error.issues
      .map((issue) => {
        const path = issue.path.join(".") || "arguments";
        return `${path}: ${issue.message}`;
      })
      .join("; ");

    return failure(`Invalid tool arguments: ${details}`);
  }

  return {
    name: config.name,
    access: config.access,

    definition: {
      type: "function",
      function: {
        name: config.name,
        description: config.description,
        parameters,
      },
    },

    validate(input) {
      const result = parse(input);

      if (!result.success) {
        return validationError(result.error);
      }

      return null;
    },

    preview: config.preview
      ? (input) => {
          const result = parse(input);

          if (!result.success) {
            throw new Error("Cannot preview invalid arguments");
          }

          return config.preview!(result.data);
        }
      : undefined,

    autoApprove: config.autoApprove
      ? (input) => {
          const result = parse(input);

          return (
            result.success &&
            config.autoApprove!(result.data)
          );
        }
      : undefined,

    affectedPath: config.affectedPath
      ? (input) => {
          const result = parse(input);

          return result.success
            ? config.affectedPath!(result.data)
            : undefined;
        }
      : undefined,

    editable: config.editable
      ? {
          text: (input) => config.editable!.text(config.schema.parse(input)),
          withText: (input, text) =>
            config.editable!.withText(config.schema.parse(input), text),
        }
      : undefined,

    permissionKey: config.permissionKey
      ? (input) => {
          const result = parse(input);

          return result.success
            ? config.permissionKey!(result.data)
            : "invalid";
        }
      : undefined,

  prepare: config.prepare
  ? async (input) => {
      const result = config.schema.safeParse(input);

      if (!result.success) {
        throw new Error(
          "Cannot prepare invalid tool arguments"
        );
      }

      return config.prepare!(result.data);
    }
  : undefined,

    async run(input) {
      const result = parse(input);

      if (!result.success) {
        return validationError(result.error);
      }

      return config.execute(result.data);
    },
  };
}

export interface PreparedWrite {
  preview: string;
  apply(): Promise<ToolResult>;
}

export interface ForgeTool {
  name: string;
  access: ToolAccess;
  definition: OpenAI.Chat.ChatCompletionTool;

  validate(input: unknown): ToolResult | null;
  run(input: unknown): Promise<ToolResult>;

  preview?: (input: unknown) => string;
  prepare?: (input: unknown) => Promise<PreparedWrite>;
  autoApprove?: (input: unknown) => boolean;
  permissionKey?: (input: unknown) => string;
  affectedPath?: (input: unknown) => string | undefined;
  editable?: {
    text: (input: unknown) => string;
    withText: (input: unknown, text: string) => unknown;
  };
}