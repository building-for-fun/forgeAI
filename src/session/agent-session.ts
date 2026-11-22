
import type OpenAI from "openai";

import { client, model } from "../llm";
import { toolRegistry } from "../tools";

type Message = OpenAI.Chat.ChatCompletionMessageParam;

const MAX_ITERATIONS = 5;
const MAX_REQUEST_CHARS = 9_000;
const MAX_TOOL_OUTPUT_CHARS = 1_800;

function estimateSize(value: unknown): number {
  return JSON.stringify(value).length;
}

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
  private turns: Message[][] = [];
  private busy = false;

  constructor(
    private readonly systemPrompt: string
  ) {}

  getTurnCount(): number {
    return this.turns.length;
  }

  clear(): void {
    if (this.busy) {
      throw new Error(
        "Cannot clear an active session"
      );
    }

    this.turns = [];
  }

  private history(): Message[] {
    return this.turns.flat();
  }

  private saveTurn(turn: Message[]): void {
    this.turns.push(turn);
  }

  /**
   * Build a request within the estimated context budget.
   *
   * Only previously completed turns may be removed.
   * The current turn is always preserved intact.
   */
  private buildMessages(
    currentTurn: Message[],
    tools: OpenAI.Chat.ChatCompletionTool[]
  ): Message[] {
    while (true) {
      const messages: Message[] = [
        {
          role: "system",
          content: this.systemPrompt,
        },
        ...this.history(),
        ...currentTurn,
      ];

      const estimatedSize = estimateSize({
        messages,
        tools,
      });

      if (estimatedSize <= MAX_REQUEST_CHARS) {
        return messages;
      }

      if (this.turns.length === 0) {
        throw new Error(
          "The active conversation exceeds Forge's " +
          "estimated context budget. " +
          "Reduce the prompt or tool output."
        );
      }

      // Remove the oldest complete conversation turn.
      this.turns.shift();

      console.log(
        "[Forge] Removed oldest turn to fit context budget"
      );
    }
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
      // Rebuild the request before every model call.
      // This includes tool outputs from the current turn.
      const messages = this.buildMessages(turn, tools);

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
          // Preserve protocol structure if an unsupported
          // call type is ever returned.
          throw new Error(
            `Unsupported tool call type: ${call.type}`
          );
        }

        const name = call.function.name;

        if (rejectedResult !== null) {
          // A rejection stops further execution. The model
          // still needs a result for every requested call.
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

        // Preserve the conversational outcome while keeping
        // a compact, complete exchange in saved history.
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

    // The last response may be an unfinished tool sequence.
    // Save a simplified exchange rather than broken history.
    this.saveTurn([
      { role: "user", content: prompt },
      { role: "assistant", content: answer },
    ]);

    return answer;
  }
}
