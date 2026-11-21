import type OpenAI from "openai";
import { client, model } from "./llm";
import { readFileTool } from "./tools/read-file";
import { listFilesTool } from "./tools/list-files";
import { searchFilesTool } from "./tools/search-files";
import { gitStatusTool } from "./tools/git-status";
import { gitDiffTool } from "./tools/git-diff";

const MAX_ITERATIONS = 5;

const tools: OpenAI.Chat.ChatCompletionTool[] = [
  {
    type: "function",
    function: {
      name: "read_file",
      description: "Read a UTF-8 file inside the current project.",
      parameters: {
        type: "object",
        properties: {
          path: {
            type: "string",
            description: "Relative file path, e.g. src/index.ts",
          },
        },
        required: ["path"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "list_files",
      description:
        "List files recursively in a project directory. " +
        "Use this when you need to discover filenames.",
      parameters: {
        type: "object",
        properties: {
          directory: {
            type: "string",
            description: "Relative directory path, such as src or .",
          },
        },
        required: ["directory"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "search_files",
      description:
        "Search project files for an exact text pattern. " +
        "Returns matching filenames, line numbers, and text. " +
        "Use this to locate functions, classes, imports, or variables.",
      parameters: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description: "Exact text to search for, e.g. new OpenAI",
          },
          directory: {
            type: "string",
            description: "Relative directory to search, e.g. src or .",
          },
        },
        required: ["query"],
        additionalProperties: false,
      },
    },
  },
{
  type: "function",
  function: {
    name: "git_status",
    description:
      "Inspect the current Git repository. Returns the repository " +
      "root, current branch, HEAD commit, and working-tree changes. " +
      "Use this before planning code modifications.",
    parameters: {
      type: "object",
      properties: {},
      required: [],
      additionalProperties: false,
    },
  },
},

{
  type: "function",
  function: {
    name: "git_diff",
    description:
      "Inspect staged or unstaged Git changes. " +
      "Use this to understand existing modifications before editing.",
    parameters: {
      type: "object",
      properties: {
        mode: {
          type: "string",
          enum: ["staged", "unstaged"],
          description: "Which changes to inspect",
        },
      },
      required: ["mode"],
      additionalProperties: false,
    },
  },
}

];

async function executeTool(name: string, argsJSON: string): Promise<string> {
  try {
    const args: unknown = JSON.parse(argsJSON);

    if (!args || typeof args !== "object") {
      throw new Error("Invalid tool arguments");
    }

    if (name === "read_file") {
      if (!("path" in args) || typeof args.path !== "string") {
        throw new Error("Invalid read_file arguments");
      }

      console.log(`[Forge] Reading: ${args.path}`);
      return await readFileTool(args.path);
    }

    if (name === "list_files") {
      if (!("directory" in args) || typeof args.directory !== "string") {
        throw new Error("Invalid list_files arguments");
      }

      console.log(`[Forge] Listing: ${args.directory}`);
      return await listFilesTool(args.directory);
    }

    if (name === "search_files") {
      if (!("query" in args) || typeof args.query !== "string") {
        throw new Error("Invalid search_files query");
      }

      const directory =
        "directory" in args && typeof args.directory === "string"
          ? args.directory
          : ".";

      console.log(`[Forge] Searching for "${args.query}" in ${directory}`);

      return await searchFilesTool(args.query, directory);
    }
if (name === "git_status") {
  console.log("[Forge] Checking Git status");
  return await gitStatusTool();
}

if (name === "git_diff") {
  if (
    !("mode" in args) ||
    (args.mode !== "staged" && args.mode !== "unstaged")
  ) {
    throw new Error("Invalid git_diff mode");
  }

  console.log(`[Forge] Inspecting ${args.mode} changes`);

  return await gitDiffTool(args.mode);
}
    throw new Error(`Unknown tool: ${name}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);

    console.error(`[Forge] Tool error: ${message}`);
    return `Tool error: ${message}`;
  }
}

export async function runAgent(task: string): Promise<string> {
  const messages: OpenAI.Chat.ChatCompletionMessageParam[] = [
    {
      role: "system",
      content:
        "You are Forge, a coding agent. Use tools to inspect files " +
        "when needed. Never invent file contents. " +
        "When you have enough information, answer the user.",
    },
    {
      role: "user",
      content: task,
    },
  ];

  for (let iteration = 1; iteration <= MAX_ITERATIONS; iteration++) {
    console.log(`\n[Forge] Iteration ${iteration}/${MAX_ITERATIONS}`);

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

    if (!message.tool_calls?.length) {
      console.log("[Forge] Task completed.");
      return message.content ?? "";
    }

    for (const call of message.tool_calls) {
      if (call.type !== "function") {
        continue;
      }

      console.log(`[Forge] Tool requested: ${call.function.name}`);

      const result = await executeTool(
        call.function.name,
        call.function.arguments,
      );

      messages.push({
        role: "tool",
        tool_call_id: call.id,
        content: result,
      });
    }
  }

  return (
    `Forge stopped after ${MAX_ITERATIONS} iterations ` +
    `without producing a final answer.`
  );
}
