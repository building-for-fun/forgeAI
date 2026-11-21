
import type OpenAI from "openai";

import { client, model } from "./llm";
import { toolRegistry } from "./tools";

const MAX_ITERATIONS = 5;

const SYSTEM_PROMPT = `
You are Forge, a local AI coding agent.

GENERAL RULES:
- Use tools to inspect the repository when needed.
- Never invent file contents or tool execution results.
- Base answers on actual tool results.
- Answer the user when you have enough information.

GIT RULES:
- Inspect Git status before planning code modifications.
- Distinguish staged, unstaged and untracked changes.
- Use git_diff to inspect existing modifications.
- Never discard or overwrite existing user changes.

FILE OPERATIONS:
- Use create_file only for new files.
- Never overwrite existing files.
- Every file creation requires user approval.
- If an operation is rejected, do not retry it.
- Never claim success without tool confirmation.

Always report actual outcomes.
`.trim();

export async function runAgent(task: string): Promise<string> {
  const messages: OpenAI.Chat.ChatCompletionMessageParam[] = [
    {
      role: "system",
      content: SYSTEM_PROMPT,
    },
    {
      role: "user",
      content: task,
    },
  ];

  const tools = toolRegistry.getDefinitions();

  for (
    let iteration = 1;
    iteration <= MAX_ITERATIONS;
    iteration++
  ) {
    console.log(
      `\n[Forge] Iteration ${iteration}/${MAX_ITERATIONS}`
    );

    const response = await client.chat.completions.create({
      model,
      messages,
      tools,
      tool_choice: "auto",
    });

    const message = response.choices[0]?.message;

    if (!message) {
      throw new Error("Model returned no message");
    }

    messages.push(message);

    // Final model response.
    if (!message.tool_calls?.length) {
      console.log("[Forge] Task completed.");

      return message.content ?? "";
    }

    // Execute requested tools.
    for (const call of message.tool_calls) {
      if (call.type !== "function") {
        continue;
      }

      console.log(
        `[Forge] Tool requested: ${call.function.name}`
      );

      const result = await toolRegistry.execute(
        call.function.name,
        call.function.arguments
      );

      messages.push({
        role: "tool",
        tool_call_id: call.id,
        content: JSON.stringify(result),
      });

      // The runtime, not the model, handles rejection.
      if (result.status === "rejected") {
        console.log(
          "[Forge] Operation rejected. Stopping agent."
        );

        return (
          `Operation rejected by user.\n` +
          `${result.message}\n` +
          `No changes were applied by the rejected operation.`
        );
      }
    }
  }

  console.log("[Forge] Maximum iterations reached.");

  return (
    `Forge stopped after ${MAX_ITERATIONS} iterations ` +
    `without producing a final answer.`
  );
}
