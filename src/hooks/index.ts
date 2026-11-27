import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { forgeHome, projectTrust } from "../permissions/trust";
import { safeEnv } from "../security/paths";
import { sandboxed } from "../security/sandbox";

export type HookEvent = "PreToolUse" | "PostToolUse" | "UserPromptSubmit";

export type Hook = {
  matcher?: string;
  command: string;
  timeout: number;
  source: string;
  // Run inside the OS sandbox (default); set "sandbox": false to opt out.
  sandbox: boolean;
};

export type HookOutcome = {
  // Set when a hook exited with code 2; the reason comes from its stderr.
  blocked?: string;
  // Extra text from hooks (stdout for UserPromptSubmit).
  output: string;
};

const EVENTS: readonly HookEvent[] = ["PreToolUse", "PostToolUse", "UserPromptSubmit"];
const DEFAULT_TIMEOUT_S = 10;
const MAX_OUTPUT_CHARS = 2_000;

function readHooks(path: string, source: string, event: HookEvent): Hook[] {
  if (!existsSync(path)) return [];

  try {
    const list = JSON.parse(readFileSync(path, "utf8"))?.hooks?.[event];

    if (!Array.isArray(list)) return [];

    return list
      .filter((h) => h && typeof h.command === "string" && h.command.trim())
      .map((h) => ({
        matcher: typeof h.matcher === "string" ? h.matcher : undefined,
        command: h.command,
        timeout:
          typeof h.timeout === "number" && h.timeout > 0 ? Math.min(h.timeout, 120) : DEFAULT_TIMEOUT_S,
        source,
        sandbox: h.sandbox !== false,
      }));
  } catch (error) {
    console.warn(`[Forge] Hooks: cannot read ${path}: ${String(error)}`);
    return [];
  }
}

/**
 * Hooks from ~/.forge/hooks.json, plus <project>/.forge/hooks.json in
 * trusted projects (hooks run arbitrary shell commands).
 */
export function loadHooks(event: HookEvent): Hook[] {
  const hooks = readHooks(join(forgeHome(), "hooks.json"), "~/.forge/hooks.json", event);
  const trust = projectTrust();

  if (trust.isTrusted()) {
    hooks.push(
      ...readHooks(join(trust.root, ".forge", "hooks.json"), ".forge/hooks.json", event)
    );
  }

  return hooks;
}

export function allHooks(): Array<Hook & { event: HookEvent }> {
  return EVENTS.flatMap((event) => loadHooks(event).map((h) => ({ ...h, event })));
}

function matches(hook: Hook, tool: string | undefined): boolean {
  if (!hook.matcher || tool === undefined) return true;

  try {
    return new RegExp(`^(?:${hook.matcher})$`).test(tool);
  } catch {
    return false;
  }
}

function execute(hook: Hook, payload: unknown): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const root = projectTrust().root;
    let argv = ["sh", "-c", hook.command];

    try {
      if (hook.sandbox) argv = sandboxed(argv, root);
    } catch (error) {
      // Sandbox required but unavailable: block rather than run unconfined.
      resolve({
        code: 2,
        stdout: "",
        stderr: error instanceof Error ? error.message : String(error),
      });
      return;
    }

    const child = spawn(argv[0], argv.slice(1), {
      cwd: root,
      stdio: ["pipe", "pipe", "pipe"],
      env: safeEnv({ FORGE_PROJECT_DIR: root }),
    });

    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), hook.timeout * 1000);

    child.stdout.setEncoding("utf8").on("data", (d: string) => (stdout += d));
    child.stderr.setEncoding("utf8").on("data", (d: string) => (stderr += d));
    child.on("error", (error) => {
      clearTimeout(timer);
      resolve({ code: 1, stdout, stderr: error.message });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });

    // The hook may exit without reading stdin.
    child.stdin.on("error", () => undefined);
    child.stdin.end(JSON.stringify(payload));
  });
}

/**
 * Runs every matching hook for an event, in order. A hook that exits
 * with code 2 blocks the action (stderr explains why); other failures
 * only log a warning.
 */
export async function runHooks(
  event: HookEvent,
  payload: { tool?: string } & Record<string, unknown>
): Promise<HookOutcome> {
  const outcome: HookOutcome = { output: "" };

  for (const hook of loadHooks(event)) {
    if (!matches(hook, payload.tool)) continue;

    const result = await execute(hook, { event, ...payload });

    if (result.code === 2) {
      outcome.blocked = result.stderr.trim().slice(0, MAX_OUTPUT_CHARS) || `Blocked by hook: ${hook.command}`;
      return outcome;
    }

    if (result.code !== 0) {
      console.warn(`[Forge] Hook failed (${result.code}): ${hook.command}`);
      continue;
    }

    if (result.stdout.trim()) {
      outcome.output += (outcome.output ? "\n" : "") + result.stdout.trim().slice(0, MAX_OUTPUT_CHARS);
    }
  }

  return outcome;
}
