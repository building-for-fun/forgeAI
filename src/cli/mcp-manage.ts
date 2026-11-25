import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { forgeHome, resolveProjectRoot } from "../permissions/trust";

type RawServer = Record<string, unknown>;

const NAME = /^[a-z0-9][a-z0-9_-]{0,31}$/i;

// Popular servers that need no API key.
export const MCP_PRESETS: Record<string, { description: string; server: RawServer }> = {
  filesystem: {
    description: "Read/write files in the current directory",
    server: { command: "npx", args: ["-y", "@modelcontextprotocol/server-filesystem", "."] },
  },
  memory: {
    description: "Persistent knowledge-graph memory",
    server: { command: "npx", args: ["-y", "@modelcontextprotocol/server-memory"] },
  },
  context7: {
    description: "Up-to-date library documentation",
    server: { command: "npx", args: ["-y", "@upstash/context7-mcp"] },
  },
  playwright: {
    description: "Browser automation",
    server: { command: "npx", args: ["-y", "@playwright/mcp@latest"] },
  },
};

export function mcpConfigPath(project: boolean): string {
  return project
    ? join(resolveProjectRoot(), ".forge", "mcp.json")
    : join(forgeHome(), "mcp.json");
}

function read(path: string): { mcpServers: Record<string, RawServer> } & Record<string, unknown> {
  if (!existsSync(path)) return { mcpServers: {} };

  let data: Record<string, unknown>;

  try {
    data = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    throw new Error(`${path} is not valid JSON; fix it before editing`);
  }

  const servers = (data.mcpServers ?? {}) as Record<string, RawServer>;
  return { ...data, mcpServers: servers };
}

function write(path: string, data: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(data, null, 2) + "\n", { mode: 0o600 });
  // Env values and headers may hold secrets.
  chmodSync(path, 0o600);
}

export function addMcpServer(
  path: string,
  name: string,
  server: RawServer,
  force: boolean
): void {
  if (!NAME.test(name)) {
    throw new Error("Server name must be letters, digits, _ or - (max 32 chars)");
  }

  const data = read(path);

  if (data.mcpServers[name] && !force) {
    throw new Error(`"${name}" already exists in ${path} (use --force)`);
  }

  data.mcpServers[name] = server;
  write(path, data);
}

export function removeMcpServer(path: string, name: string): boolean {
  const data = read(path);

  if (!data.mcpServers[name]) return false;

  delete data.mcpServers[name];
  write(path, data);
  return true;
}

export function listMcpServers(path: string): Array<[string, RawServer]> {
  return Object.entries(read(path).mcpServers);
}

function pairs(values: string[], label: string): Record<string, string> {
  const out: Record<string, string> = {};

  for (const value of values) {
    const i = value.indexOf("=");
    if (i < 1) throw new Error(`${label} must look like KEY=VALUE: ${value}`);
    out[value.slice(0, i)] = value.slice(i + 1);
  }

  return out;
}

/** Builds a server entry from CLI args (everything after `--` is the command). */
export function parseServerArgs(args: string[]): {
  name?: string;
  server?: RawServer;
  project: boolean;
  force: boolean;
  preset?: string;
} {
  const sep = args.indexOf("--");
  const head = sep >= 0 ? args.slice(0, sep) : args;
  const tail = sep >= 0 ? args.slice(sep + 1) : [];

  const env: string[] = [];
  const headers: string[] = [];
  const positional: string[] = [];
  let url: string | undefined;
  let preset: string | undefined;
  let project = false;
  let force = false;

  for (let i = 0; i < head.length; i++) {
    const arg = head[i];
    const value = () => {
      const next = head[++i];
      if (next === undefined) throw new Error(`${arg} needs a value`);
      return next;
    };

    if (arg === "--env") env.push(value());
    else if (arg === "--header") headers.push(value());
    else if (arg === "--url") url = value();
    else if (arg === "--preset") preset = value();
    else if (arg === "--project") project = true;
    else if (arg === "--force") force = true;
    else if (arg.startsWith("--")) throw new Error(`Unknown option: ${arg}`);
    else positional.push(arg);
  }

  const name = positional[0] ?? preset;

  if (preset) {
    const found = MCP_PRESETS[preset];
    if (!found) throw new Error(`Unknown preset "${preset}". Available: ${Object.keys(MCP_PRESETS).join(", ")}`);
    const server = { ...found.server, ...(env.length ? { env: pairs(env, "--env") } : {}) };
    return { name, server, project, force, preset };
  }

  if (url) {
    if (!/^https?:\/\//.test(url)) throw new Error("--url must start with http:// or https://");
    return {
      name,
      server: { url, ...(headers.length ? { headers: pairs(headers, "--header") } : {}) },
      project,
      force,
    };
  }

  if (tail.length) {
    return {
      name,
      server: {
        command: tail[0],
        args: tail.slice(1),
        ...(env.length ? { env: pairs(env, "--env") } : {}),
      },
      project,
      force,
    };
  }

  return { name, project, force };
}

const MCP_HELP = `Usage:
  forge mcp add <name> -- <command> [args...]      stdio server
  forge mcp add <name> --url <https://...>         HTTP server
  forge mcp add --preset <name>                    ready-made server
  forge mcp presets | list | remove <name>

Options: --env KEY=VALUE  --header KEY=VALUE  --project  --force
Examples:
  forge mcp add github --env GITHUB_PERSONAL_ACCESS_TOKEN=... -- npx -y @modelcontextprotocol/server-github
  forge mcp add --preset context7

Servers save to ~/.forge/mcp.json, or ./.forge/mcp.json with --project
(project servers only load in trusted projects). Restart Forge to apply.`;

export async function runMcpCommand(args: string[]): Promise<void> {
  const [command, ...rest] = args;
  const project = rest.includes("--project");
  const path = mcpConfigPath(project);

  if (command === "presets") {
    console.log(
      Object.entries(MCP_PRESETS).map(([n, p]) => `${n.padEnd(12)} ${p.description}`).join("\n")
    );
  } else if (command === "list") {
    const servers = listMcpServers(path);
    console.log(
      servers.length
        ? servers
            .map(([n, s]) => `${n.padEnd(16)} ${s.url ?? [s.command, ...((s.args as string[]) ?? [])].join(" ")}`)
            .join("\n")
        : `No MCP servers in ${path}`
    );
  } else if (command === "remove" && rest[0] && !rest[0].startsWith("--")) {
    console.log(removeMcpServer(path, rest[0]) ? `Removed ${rest[0]}` : `${rest[0]} not found in ${path}`);
  } else if (command === "add") {
    const parsed = parseServerArgs(rest);

    if (!parsed.name || !parsed.server) {
      console.log(MCP_HELP);
      process.exitCode = 1;
      return;
    }

    const target = mcpConfigPath(parsed.project);
    addMcpServer(target, parsed.name, parsed.server, parsed.force);
    console.log(`Added MCP server "${parsed.name}" to ${target}. Restart Forge to connect.`);
  } else {
    console.log(MCP_HELP);
    process.exitCode = command ? 1 : 0;
  }
}
