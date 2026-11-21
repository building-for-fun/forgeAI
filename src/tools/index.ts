
import { ToolRegistry } from "./registry";

import { readFileTool } from "./read-file";
import { listFilesTool } from "./list-files";
import { searchFilesTool } from "./search-files";
import { gitStatusTool } from "./git-status";
import { gitDiffTool } from "./git-diff";
import { createFileTool } from "./create-file";

import {
  success,
  rejected,
  requiredString,
  optionalString,
} from "./types";

export const toolRegistry = new ToolRegistry();

// ---------------------------------------------
// Filesystem tools
// ---------------------------------------------

toolRegistry.register({
  access: "read",
  definition: {
    type: "function",
    function: {
      name: "read_file",
      description: "Read a UTF-8 file inside the current project.",
      parameters: {
        type: "object",
        properties: {
          path: {
            type: "string",
            description: "Relative file path",
          },
        },
        required: ["path"],
        additionalProperties: false,
      },
    },
  },
  async execute(args) {
    const path = requiredString(args, "path");

    console.log(`[Forge] Reading: ${path}`);

    return success(await readFileTool(path));
  },
});

toolRegistry.register({
  access: "read",
  definition: {
    type: "function",
    function: {
      name: "list_files",
      description: "Discover project files recursively.",
      parameters: {
        type: "object",
        properties: {
          directory: {
            type: "string",
            description: "Relative directory, e.g. src",
          },
        },
        required: ["directory"],
        additionalProperties: false,
      },
    },
  },
  async execute(args) {
    const directory = requiredString(args, "directory");

    console.log(`[Forge] Listing: ${directory}`);

    return success(await listFilesTool(directory));
  },
});

toolRegistry.register({
  access: "read",
  definition: {
    type: "function",
    function: {
      name: "search_files",
      description:
        "Find exact text in repository files. " +
        "Returns matching paths, line numbers and content.",
      parameters: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description: "Exact text to search for",
          },
          directory: {
            type: "string",
            description: "Optional relative directory",
          },
        },
        required: ["query"],
        additionalProperties: false,
      },
    },
  },
  async execute(args) {
    const query = requiredString(args, "query");
    const directory = optionalString(args, "directory", ".");

    console.log(`[Forge] Searching: ${query}`);

    return success(await searchFilesTool(query, directory));
  },
});

// ---------------------------------------------
// Git tools
// ---------------------------------------------

toolRegistry.register({
  access: "read",
  definition: {
    type: "function",
    function: {
      name: "git_status",
      description:
        "Inspect Git branch, commit and working-tree changes.",
      parameters: {
        type: "object",
        properties: {},
        required: [],
        additionalProperties: false,
      },
    },
  },
  async execute() {
    console.log("[Forge] Checking Git status");

    return success(await gitStatusTool());
  },
});

toolRegistry.register({
  access: "read",
  definition: {
    type: "function",
    function: {
      name: "git_diff",
      description: "Inspect staged or unstaged Git changes.",
      parameters: {
        type: "object",
        properties: {
          mode: {
            type: "string",
            enum: ["staged", "unstaged"],
            description: "Diff mode",
          },
        },
        required: ["mode"],
        additionalProperties: false,
      },
    },
  },
  async execute(args) {
    const mode = requiredString(args, "mode");

    if (mode !== "staged" && mode !== "unstaged") {
      throw new Error("Invalid git_diff mode");
    }

    console.log(`[Forge] Inspecting ${mode} changes`);

    return success(await gitDiffTool(mode));
  },
});

// ---------------------------------------------
// Write tools
// ---------------------------------------------

toolRegistry.register({
  access: "write",
  definition: {
    type: "function",
    function: {
      name: "create_file",
      description:
        "Propose creating a new file. " +
        "Requires user approval and cannot overwrite files.",
      parameters: {
        type: "object",
        properties: {
          path: {
            type: "string",
            description: "Relative path of the new file",
          },
          content: {
            type: "string",
            description: "Complete UTF-8 file content",
          },
        },
        required: ["path", "content"],
        additionalProperties: false,
      },
    },
  },
  async execute(args) {
    const path = requiredString(args, "path");

    // Content may legitimately be an empty string.
    const content = args.content;

    if (typeof content !== "string") {
      throw new Error("Invalid create_file content");
    }

    console.log(
      `[Forge] Requesting approval to create ${path}`
    );

    const result = await createFileTool(path, content);

    if (
      result.startsWith("Rejected by user:") ||
      result.startsWith("Rejected:")
    ) {
      return rejected(result);
    }

    if (!result.startsWith("Successfully created ")) {
      throw new Error(`Unexpected create_file result: ${result}`);
    }

    return success(result);
  },
});
