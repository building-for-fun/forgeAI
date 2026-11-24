
import { client, model } from "../llm";
import { toolRegistry } from "../tools";

import {
  selectContext,
  type ContextStats,
  type Message,
} from "./context";

import type { AgentSessionOptions } from "./events";

import { limits } from "./limits";

const MAX_ITERATIONS = limits.maxIterations;
const MAX_REQUEST_CHARS = limits.maxRequestChars;
const MAX_TOOL_OUTPUT_CHARS = limits.maxToolOutputChars;

function limitToolOutput(message: string): string {
  if (message.length <= MAX_TOOL_OUTPUT_CHARS) {
    return message;
  }

  return (
    message.slice(0, MAX_TOOL_OUTPUT_CHARS) +
    "\n[Tool output truncated]"
  );
}

export class AgentSession {
  private readonly turns: Message[][] = [];
  private busy = false;
  private lastContext: ContextStats | null = null;

  private readonly allowedTools: Set<string> | null;

  constructor(
    private readonly systemPrompt: string,
    private readonly options: AgentSessionOptions = {}
  ) {
    this.allowedTools = options.allowedTools
      ? new Set(options.allowedTools)
      : null;
  }

  private emit(
    event: Parameters<
      NonNullable<AgentSessionOptions["onEvent"]>
    >[0]
  ): void {
    this.options.onEvent?.(event);
  }

  getTurnCount(): number {
    return this.turns.length;
  }

  getStats(): ContextStats {
    return (
      this.lastContext ?? {
        completedTurns: this.turns.length,
        retainedTurns: 0,
        omittedTurns: 0,
        estimatedContextChars: 0,
        contextBudgetChars: MAX_REQUEST_CHARS,
      }
    );
  }

  clear(): void {
    if (this.busy) {
      throw new Error("Cannot clear an active session");
    }

    this.turns.length = 0;
    this.lastContext = null;
  }

  private saveTurn(turn: Message[]): void {
    this.turns.push(turn);
  }

  async send(
    prompt: string,
    signal?: AbortSignal
  ): Promise<string> {
    if (this.busy) {
      throw new Error(
        "AgentSession is already processing a prompt"
      );
    }

    const input = prompt.trim();

    if (!input) {
      throw new Error("Prompt cannot be empty");
    }

    this.busy = true;

    try {
      return await this.process(input, signal);
    } finally {
      this.busy = false;
    }
  }

  private async process(
    prompt: string,
    signal?: AbortSignal
  ): Promise<string> {
    const turn: Message[] = [
      { role: "user", content: prompt },
    ];

    // Only advertise permitted tools to the model.
    const tools = toolRegistry
      .getDefinitions()
      .filter((definition) => {
        if (this.allowedTools === null) {
          return true;
        }

        return (
          definition.type === "function" &&
          this.allowedTools.has(
            definition.function.name
          )
        );
      });

    for (
      let iteration = 0;
      iteration < MAX_ITERATIONS;
      iteration++
    ) {
      const context = selectContext({
        systemPrompt: this.systemPrompt,
        completedTurns: this.turns,
        activeTurn: turn,
        tools,
        maxChars: MAX_REQUEST_CHARS,
      });

      this.lastContext = context.stats;

      this.emit({
        type: "iteration.started",
        iteration: iteration + 1,
        maxIterations: MAX_ITERATIONS,
      });

      signal?.throwIfAborted();

      const response = await client.chat.completions.create(
        {
          model,
          messages: context.messages,
          tools,
          tool_choice: tools.length > 0 ? "auto" : "none",
        },
        { signal }
      );

      const assistant = response.choices[0]?.message;

      if (!assistant) {
        throw new Error("LLM returned no message");
      }

      if (!assistant.tool_calls?.length) {
        const answer =
          assistant.content?.trim() ||
          "The model returned an empty response.";

        turn.push({
          role: "assistant",
          content: answer,
        });

        this.saveTurn(turn);

        this.emit({
          type: "turn.completed",
          content: answer,
        });

        return answer;
      }

      const assistantMessage: Message = {
        role: "assistant",
        content: assistant.content,
        tool_calls: assistant.tool_calls,
      };

      turn.push(assistantMessage);

      let rejectedResult: string | null = null;

      for (const call of assistant.tool_calls) {
        if (call.type !== "function") {
          throw new Error(
            `Unsupported tool call type: ${call.type}`
          );
        }

        const name = call.function.name;

        signal?.throwIfAborted();

        if (rejectedResult !== null) {
          turn.push({
            role: "tool",
            tool_call_id: call.id,
            content: JSON.stringify({
              status: "rejected",
              message:
                "Skipped because an earlier operation " +
                "was rejected.",
            }),
          });

          continue;
        }

        this.emit({
          type: "tool.started",
          name,
        });

        // Defense in depth: do not execute a tool
        // omitted from this session's allowlist,
        // even if the model requests it.
        const result =
          this.allowedTools !== null &&
          !this.allowedTools.has(name)
            ? {
                status: "error" as const,
                message: `Tool not available in this session: ${name}`,
              }
            : await toolRegistry.execute(
                name,
                call.function.arguments
              );

        this.emit({
          type: "tool.completed",
          name,
          status: result.status,
        });

        turn.push({
          role: "tool",
          tool_call_id: call.id,
          content: JSON.stringify({
            status: result.status,
            message: limitToolOutput(result.message),
          }),
        });

        if (result.status === "rejected") {
          rejectedResult = result.message;
        }
      }

      if (rejectedResult !== null) {
        const answer =
          "Operation rejected.\n" +
          rejectedResult +
          "\nThe rejected operation was not executed.";

        this.saveTurn([
          { role: "user", content: prompt },
          { role: "assistant", content: answer },
        ]);

        this.emit({
          type: "turn.completed",
          content: answer,
        });

        return answer;
      }
    }

    const answer =
      "Forge reached its tool iteration limit. " +
      "The task may be incomplete. " +
      "Check tool results before assuming changes succeeded.";

    this.saveTurn([
      { role: "user", content: prompt },
      { role: "assistant", content: answer },
    ]);

    this.emit({
      type: "turn.completed",
      content: answer,
    });

    return answer;
  }
}
