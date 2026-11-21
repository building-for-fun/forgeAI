
import type OpenAI from "openai";

import { client, model } from "./llm";
import { readFileTool } from "./tools/read-file";
import { listFilesTool } from "./tools/list-files";
import { searchFilesTool } from "./tools/search-files";
import { gitStatusTool } from "./tools/git-status";
import { gitDiffTool } from "./tools/git-diff";
import { createFileTool } from "./tools/create-file";

const MAX_ITERATIONS = 5;

type ToolResult = {
  status: "success" | "rejected" | "error";
  message: string;
};

// ---------------------------------------------
// Tool Definitions
// ---------------------------------------------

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
        "Returns matching filenames, line numbers, and text.",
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
  },
  {
    type: "function",
    function: {
      name: "create_file",
      description:
        "Propose creation of a new source file. " +
        "Requires explicit user approval before writing. " +
        "Never overwrites existing files.",
      parameters: {
        type: "object",
        properties: {
          path: {
            type: "string",
            description: "Relative path of the new file",
          },
          content: {
            type: "string",
            description: "Complete UTF-8 content of the new file",
          },
        },
        required: ["path", "content"],
        additionalProperties: false,
      },
    },
  },
];

// ---------------------------------------------
// Tool Executor
// ---------------------------------------------

async function executeTool(
  name: string,
  argsJSON: string
): Promise<ToolResult> {
  try {
    const args: unknown = JSON.parse(argsJSON);

    if (!args || typeof args !== "object" || Array.isArray(args)) {
      throw new Error("Invalid tool arguments");
    }

    // READ FILE
    if (name === "read_file") {
      if (!("path" in args) || typeof args.path !== "string") {
        throw new Error("Invalid read_file arguments");
      }

      console.log(`[Forge] Reading: ${args.path}`);

      const content = await readFileTool(args.path);

      return {
        status: "success",
        message: content,
      };
    }

    // LIST FILES
    if (name === "list_files") {
      if (
        !("directory" in args) ||
        typeof args.directory !== "string"
      ) {
        throw new Error("Invalid list_files arguments");
      }

      console.log(`[Forge] Listing: ${args.directory}`);

      const result = await listFilesTool(args.directory);

      return {
        status: "success",
        message: result,
      };
    }

    // SEARCH FILES
    if (name === "search_files") {
      if (!("query" in args) || typeof args.query !== "string") {
        throw new Error("Invalid search_files query");
      }

      const directory =
        "directory" in args && typeof args.directory === "string"
          ? args.directory
          : ".";

      console.log(
        `[Forge] Searching for "${args.query}" in ${directory}`
      );

      const result = await searchFilesTool(args.query, directory);

      return {
        status: "success",
        message: result,
      };
    }

    // GIT STATUS
    if (name === "git_status") {
      console.log("[Forge] Checking Git status");

      const result = await gitStatusTool();

      return {
        status: "success",
        message: result,
      };
    }

    // GIT DIFF
    if (name === "git_diff") {
      if (
        !("mode" in args) ||
        (args.mode !== "staged" && args.mode !== "unstaged")
      ) {
        throw new Error("Invalid git_diff mode");
      }

      console.log(`[Forge] Inspecting ${args.mode} changes`);

      const result = await gitDiffTool(args.mode);

      return {
        status: "success",
        message: result,
      };
    }

    // CREATE FILE
    if (name === "create_file") {
      if (
        !("path" in args) ||
        typeof args.path !== "string" ||
        !("content" in args) ||
        typeof args.content !== "string"
      ) {
        throw new Error("Invalid create_file arguments");
      }

      console.log(
        `[Forge] Requesting approval to create ${args.path}`
      );

      const result = await createFileTool(
        args.path,
        args.content
      );

      // Existing createFileTool returns rejection strings.
      // Convert them to structured execution results.
      if (
        result.startsWith("Rejected by user:") ||
        result.startsWith("Rejected:")
      ) {
        return {
          status: "rejected",
          message: result,
        };
      }

      if (!result.startsWith("Successfully created ")) {
        throw new Error(
          `Unexpected create_file result: ${result}`
        );
      }

      return {
        status: "success",
        message: result,
      };
    }

    throw new Error(`Unknown tool: ${name}`);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : String(error);

    console.error(`[Forge] Tool error: ${message}`);

    return {
      status: "error",
      message,
    };
  }
}

// ---------------------------------------------
// Agent Runtime
// ---------------------------------------------

export async function runAgent(task: string): Promise<string> {
  const messages: OpenAI.Chat.ChatCompletionMessageParam[] = [
    {
      role: "system",
      content: `
You are Forge, a local AI coding agent.

GENERAL RULES:
- Use tools to inspect files when needed.
- Never invent file contents or execution results.
- Base answers on actual tool results.
- When you have enough information, answer the user.

GIT RULES:
- Before planning code modifications, inspect Git status.
- Distinguish staged, unstaged, and untracked changes.
- Inspect staged changes using git_diff mode "staged".
- Inspect unstaged changes using git_diff mode "unstaged".
- Never assume an empty diff means the repository is clean.
- Never discard, reset, or overwrite existing user changes.

FILE CREATION RULES:
- Use create_file only for new files.
- Never overwrite existing files.
- Every file creation requires explicit user approval.
- If the user rejects an operation, do not retry it.
- Never claim a file was created unless the tool confirms success.
- Treat tool errors as failures, not successful operations.

Always report actual outcomes rather than intended outcomes.
`.trim(),
    },
    {
      role: "user",
      content: task,
    },
  ];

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

    // No tool calls means the agent has produced a final answer.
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

      const result = await executeTool(
        call.function.name,
        call.function.arguments
      );

      console.log(
        `[Forge] Tool ${call.function.name}: ${result.status}`
      );

      console.log(
        `[Forge] Result: ${result.message.slice(0, 200)}`
      );

      // Send structured result to the LLM.
      messages.push({
        role: "tool",
        tool_call_id: call.id,
        content: JSON.stringify(result),
      });

      // IMPORTANT:
      // Rejection is controlled by Forge, not the LLM.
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
