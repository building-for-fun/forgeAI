
import OpenAI from "openai";
import { client } from "./llm";
import { readFileTool } from "./tools/read-file";

const readFileDefinition: OpenAI.Chat.ChatCompletionTool = {
  type: "function",
  function: {
    name: "read_file",
    description:
      "Read a UTF-8 text file from the current project.",
    parameters: {
      type: "object",
      properties: {
        path: {
          type: "string",
          description:
            "Relative file path, such as package.json",
        },
      },
      required: ["path"],
      additionalProperties: false,
    },
  },
};

export async function runAgent(task: string) {
  const messages: OpenAI.Chat.ChatCompletionMessageParam[] = [
    {
      role: "user",
      content: task,
    },
  ];

  console.log("[Forge] Asking LLM...");

  const response = await client.chat.completions.create({
    model: process.env.LLM_MODEL!,
    messages,
    tools: [readFileDefinition],
    tool_choice: "auto",
  });

  const message = response.choices[0]?.message;

  if (!message) {
    throw new Error("No response from model");
  }

  if (!message.tool_calls?.length) {
    return message.content;
  }

  messages.push(message);

  for (const call of message.tool_calls) {
    if (call.type !== "function") {
      continue;
    }

    let result: string;

    try {
      if (call.function.name !== "read_file") {
        throw new Error("Unknown tool");
      }

      const args: unknown = JSON.parse(
        call.function.arguments
      );

      if (
        !args ||
        typeof args !== "object" ||
        !("path" in args) ||
        typeof args.path !== "string"
      ) {
        throw new Error("Invalid read_file arguments");
      }

      console.log(`[Forge] Reading: ${args.path}`);

      result = await readFileTool(args.path);
    } catch (error) {
      result =
        error instanceof Error ? error.message : String(error);
    }

    messages.push({
      role: "tool",
      tool_call_id: call.id,
      content: result,
    });
  }

  console.log("[Forge] Sending tool results to LLM...");

  const finalResponse = await client.chat.completions.create({
    model: process.env.LLM_MODEL!,
    messages,
    tool_choice: "none",
  });

  return finalResponse.choices[0]?.message.content;
}
