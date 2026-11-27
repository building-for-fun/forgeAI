import { accessSync, constants, existsSync, mkdirSync, readFileSync } from "node:fs";
import { delimiter, join } from "node:path";

import { loadInstructions } from "./instructions";
import { loadMcpConfig } from "./mcp/config";
import { forgeHome, projectTrust } from "./permissions/trust";
import { parseRule } from "./permissions/rules";
import { allProviders } from "./providers";
import { graphAvailable } from "./graph";
import { repoMapWorthwhile } from "./repomap";
import { sandboxMode, sandboxStatus, sandboxBackend } from "./security/sandbox";
import { detectTestCommand } from "./session/verify";
import { checkEnvironment } from "./setup";

export type Level = "ok" | "warn" | "fail";

export type Check = {
  group: string;
  name: string;
  level: Level;
  detail: string;
  fix?: string;
};

const check = (
  group: string,
  name: string,
  level: Level,
  detail: string,
  fix?: string
): Check => ({ group, name, level, detail, fix });

export function onPath(program: string, path = process.env.PATH ?? ""): boolean {
  return path.split(delimiter).some((dir) => {
    if (!dir) return false;

    try {
      accessSync(join(dir, program), constants.X_OK);
      return true;
    } catch {
      return false;
    }
  });
}

// null when the file is absent or valid JSON, else the parse error.
export function jsonProblem(file: string): string | null {
  if (!existsSync(file)) return null;

  try {
    JSON.parse(readFileSync(file, "utf8"));
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

export function nodeChecks(version = process.versions.node, hasFFI = process.allowedNodeEnvironmentFlags.has("--experimental-ffi")): Check[] {
  const major = Number(version.split(".")[0]);
  const out: Check[] = [];

  out.push(
    major >= 22
      ? check("Runtime", "Node.js", "ok", `v${version}`)
      : check("Runtime", "Node.js", "fail", `v${version} is too old (need 22+)`, "Install Node 22+ (Node 26 for the TUI; see .nvmrc)")
  );
  out.push(
    hasFFI
      ? check("Runtime", "TUI support", "ok", "--experimental-ffi available")
      : check("Runtime", "TUI support", "warn", "the interactive TUI needs Node 26+; one-shot and headless modes still work", "Install Node 26 (see .nvmrc)")
  );

  return out;
}

export function configChecks(home = forgeHome(), root = projectTrust().root): Check[] {
  const files = [
    join(home, "settings.json"),
    join(home, "trust.json"),
    join(home, "mcp.json"),
    join(home, "providers.json"),
    join(root, ".forge", "settings.json"),
    join(root, ".forge", "mcp.json"),
    join(root, ".mcp.json"),
  ];
  const out: Check[] = [];
  let found = 0;

  for (const file of files) {
    if (existsSync(file)) found++;

    const problem = jsonProblem(file);

    if (problem) {
      out.push(check("Config", file, "fail", `invalid JSON: ${problem}`, "Fix or delete the file"));
    }
  }

  // Permission rules that do not parse are silently ignored at runtime.
  for (const file of [join(home, "settings.json"), join(root, ".forge", "settings.json")]) {
    if (jsonProblem(file) !== null || !existsSync(file)) continue;

    const permissions = JSON.parse(readFileSync(file, "utf8"))?.permissions ?? {};

    for (const list of ["allow", "ask", "deny"]) {
      for (const rule of Array.isArray(permissions[list]) ? permissions[list] : []) {
        if (typeof rule !== "string" || !parseRule(rule)) {
          out.push(
            check("Config", `${file} permissions.${list}`, "warn", `ignored invalid rule ${JSON.stringify(rule)}`, "Use Kind(pattern), e.g. Bash(npm test:*)")
          );
        }
      }
    }
  }

  try {
    mkdirSync(home, { recursive: true });
    accessSync(home, constants.W_OK);
  } catch {
    out.push(check("Config", home, "fail", "not writable (sessions, trust and audit log are stored here)", "Fix permissions or set FORGE_HOME"));
  }

  if (out.length === 0) {
    out.push(check("Config", "settings files", "ok", found ? `${found} file(s) valid` : "none yet (defaults)"));
  }

  return out;
}

export function toolChecks(has: (program: string) => boolean = onPath): Check[] {
  return [
    has("git")
      ? check("Tools", "git", "ok", "found")
      : check("Tools", "git", "fail", "not found; Forge's git tools and undo need it", "Install git"),
    has("gh")
      ? check("Tools", "gh", "ok", "found (gh_view, gh_pr_create)")
      : check("Tools", "gh", "warn", "not found; GitHub tools disabled", "Install https://cli.github.com (optional)"),
    has("graphify")
      ? check("Tools", "graphify", "ok", "found (graph_query)")
      : check("Tools", "graphify", "warn", "not found; knowledge-graph queries disabled", "Optional: install graphify and run `graphify update .`"),
  ];
}

export function sandboxChecks(): Check[] {
  const status = sandboxStatus();

  if (sandboxMode() === "off") {
    return [check("Safety", "Sandbox", "warn", status, "Remove FORGE_SANDBOX=0 to confine commands")];
  }

  if (!sandboxBackend()) {
    return [
      check(
        "Safety",
        "Sandbox",
        "warn",
        status,
        process.platform === "linux"
          ? "Install bubblewrap (apt/dnf install bubblewrap); set FORGE_SANDBOX_REQUIRED=1 to fail closed"
          : "Not supported on this platform; run Forge in WSL2 or a container"
      ),
    ];
  }

  return [check("Safety", "Sandbox", "ok", status)];
}

export function mcpChecks(): Check[] {
  let servers;

  try {
    servers = loadMcpConfig();
  } catch (error) {
    return [check("MCP", "servers", "fail", error instanceof Error ? error.message : String(error))];
  }

  return servers.map((s) =>
    s.config.kind === "stdio" && !onPath(s.config.command) && !existsSync(s.config.command)
      ? check("MCP", s.name, "warn", `command "${s.config.command}" not found (${s.source})`, "Install it or fix the command in mcp.json")
      : check("MCP", s.name, "ok", `${s.config.kind} (${s.source})`)
  );
}

export function projectChecks(root = projectTrust().root): Check[] {
  const trust = projectTrust();
  const out: Check[] = [
    trust.isTrusted()
      ? check("Project", "Trust", "ok", `${root} is trusted`)
      : check("Project", "Trust", "warn", `${root} is not trusted: AGENTS.md ignored, every write asks`, "Run /trust in the TUI"),
  ];
  const instructions = loadInstructions(root, undefined, trust.isTrusted());

  out.push(
    check("Project", "Instructions", instructions.sources.length ? "ok" : "warn", instructions.sources.join(", ") || "no AGENTS.md found", instructions.sources.length ? undefined : "Run /init to generate AGENTS.md")
  );

  const tests = detectTestCommand(root);

  out.push(
    tests
      ? check("Project", "Test command", "ok", `${tests.cmd} ${tests.args.join(" ")} (run automatically after edits)`)
      : check("Project", "Test command", "warn", "none detected; edits are verified by type checks only")
  );
  out.push(check("Project", "Repo map", "ok", repoMapWorthwhile(root) ? "active" : "off (small project)"));

  if (graphAvailable(root)) out.push(check("Project", "Knowledge graph", "ok", "graphify-out/graph.json found"));

  return out;
}

export async function modelChecks(): Promise<Check[]> {
  const out: Check[] = [];

  try {
    const report = await checkEnvironment();

    out.push(
      check("Model", "Backend", report.ok ? "ok" : "fail", report.lines[0], report.ok ? undefined : report.lines.slice(1).join("\n"))
    );
  } catch (error) {
    out.push(check("Model", "Backend", "fail", error instanceof Error ? error.message : String(error)));
  }

  const custom = Object.keys(allProviders()).length;
  out.push(check("Model", "Providers", "ok", `${custom} available (presets + yours)`));

  return out;
}

export async function runDoctor(): Promise<Check[]> {
  return [
    ...nodeChecks(),
    ...(await modelChecks()),
    ...configChecks(),
    ...sandboxChecks(),
    ...toolChecks(),
    ...mcpChecks(),
    ...projectChecks(),
  ];
}

const ICON: Record<Level, string> = { ok: "✓", warn: "!", fail: "✗" };

export function formatDoctor(checks: Check[]): string {
  const lines: string[] = [];
  let group = "";

  for (const c of checks) {
    if (c.group !== group) {
      group = c.group;
      lines.push("", group);
    }

    lines.push(`  ${ICON[c.level]} ${c.name}: ${c.detail}`);

    if (c.fix) lines.push(...c.fix.split("\n").map((l) => `      → ${l}`));
  }

  const fails = checks.filter((c) => c.level === "fail").length;
  const warns = checks.filter((c) => c.level === "warn").length;
  lines.push("", fails ? `${fails} problem(s), ${warns} warning(s)` : `All good${warns ? `, ${warns} warning(s)` : ""}`);

  return lines.join("\n").trim();
}

// `forge doctor [--json]`; exit code 1 when any check fails.
export async function runDoctorCommand(args: string[]): Promise<void> {
  const checks = await runDoctor();

  console.log(args.includes("--json") ? JSON.stringify(checks, null, 2) : formatDoctor(checks));

  if (checks.some((c) => c.level === "fail")) process.exitCode = 1;
}
