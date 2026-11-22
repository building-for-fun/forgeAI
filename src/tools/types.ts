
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
  run(input: unknown): Promise<ToolResult>;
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
};

export function defineTool<
  T extends z.ZodObject<z.ZodRawShape>
>(config: ToolConfig<T>): ForgeTool {
  const parameters = z.toJSONSchema(config.schema, {
    target: "draft-7",
  });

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

    async run(input: unknown): Promise<ToolResult> {
      const result = config.schema.safeParse(input);

      if (!result.success) {
        const details = result.error.issues
          .map((issue) => {
            const path = issue.path.join(".") || "arguments";
            return `${path}: ${issue.message}`;
          })
          .join("; ");

        return failure(`Invalid tool arguments: ${details}`);
      }

      return config.execute(result.data);
    },
  };
}
