
import { client, model } from "../llm";
import { toolRegistry } from "../tools";

import {
  selectContext,
  type ContextStats,
  type Message,
} from "./context";

const MAX_ITERATIONS = 5;
const MAX_REQUEST_CHARS = 9_000;
const MAX_TOOL_OUTPUT_CHARS = 1_800;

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
  // Keep the full conversation record in memory.
  private readonly turns: Message[][] = [];

  private busy = false;
  private lastContext: ContextStats | null = null;

  constructor(
    private readonly systemPrompt: string
  ) {}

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
      throw new Error(
        "Cannot clear an active session"
      );
    }

    this.turns.length = 0;
    this.lastContext = null;
  }

  private saveTurn(turn: Message[]): void {
    this.turns.push(turn);
  }

  async send(prompt: string): Promise<string> {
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
      return await this.process(input);
    } finally {
      this.busy = false;
    }
  }

  private async process(prompt: string): Promise<string> {
    const turn: Message[] = [
      {
        role: "user",
        content: prompt,
      },
    ];

    const tools = toolRegistry.getDefinitions();

    for (
      let iteration = 0;
      iteration < MAX_ITERATIONS;
      iteration++
    ) {
      // Select context without modifying stored history.
      const context = selectContext({
        systemPrompt: this.systemPrompt,
        completedTurns: this.turns,
        activeTurn: turn,
        tools,
        maxChars: MAX_REQUEST_CHARS,
      });

      this.lastContext = context.stats;

      console.log(
        `[Forge] Context: ` +
        `${context.stats.estimatedContextChars}/` +
        `${context.stats.contextBudgetChars} chars, ` +
        `${context.stats.retainedTurns}/` +
        `${context.stats.completedTurns} previous turns retained`
      );

      console.log(
        `\n[Forge] Iteration ${iteration + 1}/${MAX_ITERATIONS}`
      );

      const response = await client.chat.completions.create({
        model,
        messages: context.messages,
        tools,
        tool_choice: "auto",
      });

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

        console.log("[Forge] Task completed.");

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

        if (rejectedResult !== null) {
          // Keep tool-call/result sequences complete.
          // No additional tool executes after rejection.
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

        const name = call.function.name;

        console.log(`[Forge] Tool requested: ${name}`);

        const result = await toolRegistry.execute(
          name,
          call.function.arguments
        );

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
        console.log(
          "[Forge] Operation rejected. Stopping agent."
        );

        const answer =
          "Operation rejected.\n" +
          rejectedResult +
          "\nThe rejected operation was not executed.";

        this.saveTurn([
          { role: "user", content: prompt },
          { role: "assistant", content: answer },
        ]);

        return answer;
      }
    }

    const answer =
      "Forge reached its tool iteration limit. " +
      "The task may be incomplete. " +
      "Check tool logs before assuming changes succeeded.";

    this.saveTurn([
      { role: "user", content: prompt },
      { role: "assistant", content: answer },
    ]);

    return answer;
  }
}
