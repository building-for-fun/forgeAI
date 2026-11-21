
import type OpenAI from "openai";
import {
  failure,
  type ForgeTool,
  type ToolArguments,
  type ToolResult,
} from "./types";

export class ToolRegistry {
  private readonly tools = new Map<string, ForgeTool>();

  register(tool: ForgeTool): void {
    if (tool.definition.type !== "function") {
      throw new Error("Only function tools are supported");
    }

    const name = tool.definition.function.name;

    if (this.tools.has(name)) {
      throw new Error(`Tool already registered: ${name}`);
    }

    this.tools.set(name, tool);
  }

  getDefinitions(): OpenAI.Chat.ChatCompletionTool[] {
    return Array.from(this.tools.values()).map(
      (tool) => tool.definition
    );
  }

  getNames(): string[] {
    return Array.from(this.tools.keys());
  }

  async execute(
    name: string,
    argsJSON: string
  ): Promise<ToolResult> {
    const tool = this.tools.get(name);

    if (!tool) {
      return failure(`Unknown tool: ${name}`);
    }

    try {
      const parsed: unknown = JSON.parse(argsJSON);

      if (
        !parsed ||
        typeof parsed !== "object" ||
        Array.isArray(parsed)
      ) {
        throw new Error("Tool arguments must be an object");
      }

      const args = parsed as ToolArguments;

      console.log(`[Forge] Executing: ${name}`);

      const result = await tool.execute(args);

      console.log(`[Forge] ${name}: ${result.status}`);

      return result;
    } catch (error) {
      const message =
        error instanceof Error ? error.message : String(error);

      console.error(`[Forge] ${name} failed: ${message}`);

      return failure(message);
    }
  }
}
