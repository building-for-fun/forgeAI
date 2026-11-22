
import type OpenAI from "openai";

import { client, model } from "../llm";
import { toolRegistry } from "../tools";

type Message = OpenAI.Chat.ChatCompletionMessageParam;

const MAX_ITERATIONS = 5;

// Conservative character-based estimates, not token counts.
// Tune these after testing with forge-fast's context window.
const MAX_HISTORY_CHARS = 5_000;
const MAX_TOOL_OUTPUT_CHARS = 3_000;

function messageSize(messages: Message[]): number {
  return JSON.stringify(messages).length;
}

function limitToolOutput(message: string): string {
  if (message.length <= MAX_TOOL_OUTPUT_CHARS) {
    return message;
  }

  return (
    message.slice(0, MAX_TOOL_OUTPUT_CHARS) +
    "\n[Tool output truncated to fit context budget]"
  );
}

export class AgentSession {
  // Each entry is one complete conversation turn.
  private turns: Message[][] = [];

  // Prevent simultaneous submissions to the same session.
  private busy = false;

  constructor(private readonly systemPrompt: string) {}

  getTurnCount(): number {
    return this.turns.length;
  }

  clear(): void {
    if (this.busy) {
      throw new Error("Cannot clear an active session");
    }

    this.turns = [];
  }

  private history(): Message[] {
    return this.turns.flat();
  }

  private trimHistory(): void {
    // Keep at least the most recent completed turn.
    // Never prune individual tool-call/result messages.
    while (
      this.turns.length > 1 &&
      messageSize(this.history()) > MAX_HISTORY_CHARS
    ) {
      this.turns.shift();
    }
  }

  private saveTurn(messages: Message[]): void {
    this.turns.push(messages);
    this.trimHistory();
  }

  async send(prompt: string): Promise<string> {
    if (this.busy) {
      throw new Error("AgentSession is already processing a prompt");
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
      { role: "user", content: prompt },
    ];

    const messages: Message[] = [
      { role: "system", content: this.systemPrompt },
      ...this.history(),
      ...turn,
    ];

    const tools = toolRegistry.getDefinitions();

    for (
      let iteration = 0;
      iteration < MAX_ITERATIONS;
      iteration++
    ) {
      console.log(
        `\n[Forge] Iteration ${iteration + 1}/${MAX_ITERATIONS}`
      );

      const response = await client.chat.completions.create({
        model,
        messages,
        tools,
        tool_choice: "auto",
      });

      const assistant = response.choices[0]?.message;

      if (!assistant) {
        throw new Error("LLM returned no message");
      }

      // No tool calls means this is the final answer.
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

      // Save the assistant tool-call message before
      // its corresponding tool responses.
      const assistantMessage: Message = {
        role: "assistant",
        content: assistant.content,
        tool_calls: assistant.tool_calls,
      };

      messages.push(assistantMessage);
      turn.push(assistantMessage);

      for (const call of assistant.tool_calls) {
        if (call.type !== "function") {
          throw new Error(
            `Unsupported tool call type: ${call.type}`
          );
        }

        const name = call.function.name;

        console.log(`[Forge] Tool requested: ${name}`);

        const result = await toolRegistry.execute(
          name,
          call.function.arguments
        );

        // Keep tool-result JSON well formed when truncating
        // its message. The structured status remains intact.
        const output = JSON.stringify({
          status: result.status,
          message: limitToolOutput(result.message),
        });

        const toolMessage: Message = {
          role: "tool",
          tool_call_id: call.id,
          content: output,
        };

        messages.push(toolMessage);
        turn.push(toolMessage);

        if (result.status === "rejected") {
          console.log(
            "[Forge] Operation rejected. Stopping agent."
          );

          const answer =
            "Operation rejected.\n" +
            result.message +
            "\nThe rejected operation was not executed.";

          // Store a complete, simplified turn rather than
          // retaining potentially unanswered tool calls.
          this.saveTurn([
            { role: "user", content: prompt },
            { role: "assistant", content: answer },
          ]);

          return answer;
        }
      }
    }

    // Avoid saving an incomplete tool sequence if the
    // iteration limit was reached.
    const answer =
      "Forge reached its tool iteration limit. " +
      "The task may be incomplete. " +
      "Check the tool logs before assuming changes succeeded.";

    this.saveTurn([
      { role: "user", content: prompt },
      { role: "assistant", content: answer },
    ]);

    return answer;
  }
}
