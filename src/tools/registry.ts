
import type OpenAI from "openai";

import {
  failure,
  type ForgeTool,
  type ToolResult,
} from "./types";

export class ToolRegistry {
  private readonly tools = new Map<string, ForgeTool>();

  register(tool: ForgeTool): void {
    if (this.tools.has(tool.name)) {
      throw new Error(`Tool already registered: ${tool.name}`);
    }

    if (
      tool.definition.type !== "function" ||
      tool.definition.function.name !== tool.name
    ) {
      throw new Error(`Invalid tool definition: ${tool.name}`);
    }

    this.tools.set(tool.name, tool);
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
      const args: unknown = JSON.parse(argsJSON);

      console.log(`[Forge] Executing: ${name}`);

      const result = await tool.run(args);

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
