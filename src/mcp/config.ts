import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { forgeHome, projectTrust } from "../permissions/trust";

export type McpServerConfig =
  | {
      kind: "stdio";
      command: string;
      args: string[];
      env: Record<string, string>;
      cwd?: string;
      // Run the server inside the OS sandbox (default true).
      sandbox: boolean;
    }
  | {
      kind: "http";
      url: string;
      headers: Record<string, string>;
    };

export type McpServerEntry = {
  name: string;
  config: McpServerConfig;
  source: string;
};

const SERVER_NAME = /^[a-z0-9][a-z0-9_-]{0,31}$/i;

function stringRecord(value: unknown): Record<string, string> {
  const out: Record<string, string> = {};

  if (value && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      if (typeof item === "string") out[key] = item;
    }
  }

  return out;
}

function parseServer(raw: unknown): McpServerConfig | null {
  if (!raw || typeof raw !== "object") return null;

  const entry = raw as Record<string, unknown>;

  if (typeof entry.command === "string" && entry.command) {
    return {
      kind: "stdio",
      command: entry.command,
      args: Array.isArray(entry.args)
        ? entry.args.filter((a): a is string => typeof a === "string")
        : [],
      env: stringRecord(entry.env),
      cwd: typeof entry.cwd === "string" ? entry.cwd : undefined,
      sandbox: entry.sandbox !== false,
    };
  }

  if (typeof entry.url === "string" && /^https?:\/\//.test(entry.url)) {
    return {
      kind: "http",
      url: entry.url,
      headers: stringRecord(entry.headers),
    };
  }

  return null;
}

function readFile(path: string, source: string): McpServerEntry[] {
  if (!existsSync(path)) return [];

  try {
    const data = JSON.parse(readFileSync(path, "utf8"));
    const servers = data?.mcpServers ?? data?.servers;

    if (!servers || typeof servers !== "object") return [];

    const found: McpServerEntry[] = [];

    for (const [name, raw] of Object.entries(servers)) {
      const config = SERVER_NAME.test(name) ? parseServer(raw) : null;

      if (config) {
        found.push({ name, config, source });
      } else {
        console.warn(`[Forge] MCP: ignoring invalid server "${name}" in ${path}`);
      }
    }

    return found;
  } catch (error) {
    console.warn(`[Forge] MCP: cannot read ${path}: ${String(error)}`);
    return [];
  }
}

/**
 * Servers from ~/.forge/mcp.json, plus <project>/.forge/mcp.json and
 * <project>/.mcp.json when the project is trusted (a project config
 * can launch arbitrary commands). Project entries override user ones.
 */
export function loadMcpConfig(): McpServerEntry[] {
  const merged = new Map<string, McpServerEntry>();

  for (const entry of readFile(join(forgeHome(), "mcp.json"), "user")) {
    merged.set(entry.name, entry);
  }

  const trust = projectTrust();

  if (trust.isTrusted()) {
    for (const file of [".mcp.json", ".forge/mcp.json"]) {
      for (const entry of readFile(join(trust.root, file), "project")) {
        merged.set(entry.name, entry);
      }
    }
  }

  return [...merged.values()];
}
