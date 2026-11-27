import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { sandboxed } from "../security/sandbox";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { toolRegistry } from "../tools";
import { failure, success, type ForgeTool, type ToolResult } from "../tools/types";
import { loadMcpConfig, type McpServerEntry } from "./config";

const CONNECT_TIMEOUT_MS = 15_000;
const CALL_TIMEOUT_MS = 60_000;
const MAX_NAME = 64;

export type McpServerStatus = {
  name: string;
  source: string;
  state: "connected" | "failed";
  tools: string[];
  error?: string;
  sandboxed?: boolean;
};

type McpTool = {
  name: string;
  description?: string;
  inputSchema: { type: "object"; properties?: Record<string, unknown>; required?: string[] };
  annotations?: { readOnlyHint?: boolean };
};

const clients: Client[] = [];
const statuses: McpServerStatus[] = [];
const toolNames: string[] = [];

function sanitize(part: string): string {
  return part.replace(/[^a-zA-Z0-9_-]/g, "_");
}

// OpenAI-style tool names allow [a-zA-Z0-9_-] and at most 64 chars.
/** Shrinks an MCP input schema: tool schemas are paid for on every request. */
export function compactSchema(schema: unknown, depth = 0): Record<string, unknown> {
  if (!schema || typeof schema !== "object" || Array.isArray(schema)) {
    return schema as Record<string, unknown>;
  }

  const out: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(schema as Record<string, unknown>)) {
    if (key === "$schema" || key === "additionalProperties" || key === "title") continue;

    if (key === "description" && typeof value === "string") {
      out[key] = value.slice(0, depth === 0 ? 200 : 100);
    } else if (key === "properties" && value && typeof value === "object") {
      out[key] = Object.fromEntries(
        Object.entries(value).map(([name, child]) => [name, compactSchema(child, depth + 1)])
      );
    } else if (key === "items") {
      out[key] = compactSchema(value, depth + 1);
    } else {
      out[key] = value;
    }
  }

  return out;
}

export function mcpToolName(server: string, tool: string): string {
  return `mcp__${sanitize(server)}__${sanitize(tool)}`.slice(0, MAX_NAME);
}

function formatContent(result: unknown): string {
  const data = result as {
    content?: Array<Record<string, unknown>>;
    structuredContent?: unknown;
  };
  const parts: string[] = [];

  for (const item of data.content ?? []) {
    if (item.type === "text" && typeof item.text === "string") {
      parts.push(item.text);
    } else if (item.type === "resource") {
      const resource = item.resource as { text?: string; uri?: string } | undefined;
      parts.push(resource?.text ?? `[resource ${resource?.uri ?? ""}]`);
    } else {
      parts.push(`[${String(item.type)} content omitted]`);
    }
  }

  if (!parts.length && data.structuredContent !== undefined) {
    parts.push(JSON.stringify(data.structuredContent));
  }

  return parts.join("\n") || "(no output)";
}

function toForgeTool(server: string, client: Client, tool: McpTool): ForgeTool {
  const name = mcpToolName(server, tool.name);
  const required = tool.inputSchema.required ?? [];
  const readOnly = tool.annotations?.readOnlyHint === true;

  const asArgs = (input: unknown): Record<string, unknown> =>
    input && typeof input === "object" && !Array.isArray(input)
      ? (input as Record<string, unknown>)
      : {};

  return {
    name,
    access: readOnly ? "read" : "write",

    definition: {
      type: "function",
      function: {
        name,
        description:
          `[MCP: ${server}] ` + (tool.description ?? tool.name).slice(0, 400),
        parameters: compactSchema({ ...tool.inputSchema, type: "object" }),
      },
    },

    validate(input): ToolResult | null {
      if (!input || typeof input !== "object" || Array.isArray(input)) {
        return failure("Invalid tool arguments: expected a JSON object");
      }

      const missing = required.filter((key) => !(key in (input as object)));

      return missing.length
        ? failure(`Invalid tool arguments: missing ${missing.join(", ")}`)
        : null;
    },

    preview: (input) =>
      `MCP tool ${server}/${tool.name}\n${JSON.stringify(asArgs(input), null, 2).slice(0, 4_000)}`,

    permissionKey: () => name,

    async run(input): Promise<ToolResult> {
      const result = await client.callTool(
        { name: tool.name, arguments: asArgs(input) },
        undefined,
        { timeout: CALL_TIMEOUT_MS }
      );
      const text = formatContent(result);

      return result.isError ? failure(text) : success(text);
    },
  };
}

async function connect(entry: McpServerEntry): Promise<McpServerStatus> {
  const status: McpServerStatus = {
    name: entry.name,
    source: entry.source,
    state: "failed",
    tools: [],
  };
  const client = new Client({ name: "forge", version: "0.1.0" });

  try {
    const { config } = entry;
    // A third-party server gets the same confinement as run_command.
    const [command, ...args] =
      config.kind === "stdio" && config.sandbox
        ? sandboxed([config.command, ...config.args], config.cwd ?? process.cwd())
        : config.kind === "stdio"
          ? [config.command, ...config.args]
          : [];

    status.sandboxed =
      config.kind === "stdio" && config.sandbox && command !== config.command;

    const transport =
      config.kind === "stdio"
        ? new StdioClientTransport({
            command,
            args,
            env: config.env,
            cwd: config.cwd,
            // Inherited stderr would corrupt the TUI.
            stderr: "ignore",
          })
        : new StreamableHTTPClientTransport(new URL(config.url), {
            requestInit: { headers: config.headers },
          });

    await client.connect(transport, { timeout: CONNECT_TIMEOUT_MS });
    clients.push(client);

    const listed = await client.listTools(undefined, { timeout: CONNECT_TIMEOUT_MS });

    for (const tool of listed.tools as McpTool[]) {
      const forgeTool = toForgeTool(entry.name, client, tool);

      try {
        toolRegistry.register(forgeTool);
        toolNames.push(forgeTool.name);
        status.tools.push(forgeTool.name);
      } catch (error) {
        console.warn(`[Forge] MCP: skipping ${forgeTool.name}: ${String(error)}`);
      }
    }

    status.state = "connected";
  } catch (error) {
    status.error = error instanceof Error ? error.message : String(error);
    await client.close().catch(() => undefined);
  }

  return status;
}

/** Connect to every configured MCP server and register its tools. */
export async function startMcp(): Promise<McpServerStatus[]> {
  if (statuses.length || clients.length) return statuses;

  const results = await Promise.all(loadMcpConfig().map(connect));
  statuses.push(...results);

  return statuses;
}

export async function stopMcp(): Promise<void> {
  await Promise.all(clients.splice(0).map((c) => c.close().catch(() => undefined)));
}

export function mcpStatus(): McpServerStatus[] {
  return statuses;
}

export function mcpToolNames(): string[] {
  return [...toolNames];
}
