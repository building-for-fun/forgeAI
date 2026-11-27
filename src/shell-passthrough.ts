import { evaluateRules, subjectOf } from "./permissions/rules";
import { projectTrust } from "./permissions/trust";
import { audit } from "./security/audit";
import { redact } from "./security/redact";
import { isSafeCommand, parseCommand, runCommandTool } from "./tools/shell/run-command";

const MAX_CONTEXT_CHARS = 2_000;

export type ShellRun = {
  ok: boolean;
  command: string;
  output: string;
};

/**
 * Runs a command the user typed (`!cmd`). No approval is needed because the
 * user chose it, but deny rules, the sandbox and the audit log still apply.
 */
export async function runUserShell(line: string): Promise<ShellRun> {
  const command = line.trim();
  const fail = (output: string): ShellRun => ({ ok: false, command, output });

  if (!command) return fail("Usage: !<command>  (no pipes or shell operators)");

  let argv: string[];

  try {
    argv = parseCommand(command);
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error));
  }

  const trust = projectTrust();
  const match = evaluateRules(
    subjectOf("run_command", { command }, process.cwd()),
    process.cwd(),
    trust.root,
    trust.isTrusted()
  );

  if (match?.decision === "deny") {
    audit({ tool: "run_command", target: command, decision: "denied", via: "rule-deny", rule: match.rule });
    return fail(`Blocked by permission rule (${match.rule}).`);
  }

  const started = Date.now();
  let result: { ok: boolean; message: string };

  try {
    result = await runCommandTool(argv, isSafeCommand(argv));
  } catch (error) {
    // For example a required sandbox that is not available.
    return fail(error instanceof Error ? error.message : String(error));
  }

  audit({
    tool: "run_command",
    target: command,
    decision: "allowed",
    via: "user-shell",
    status: result.ok ? "success" : "error",
    durationMs: Date.now() - started,
  });

  return { ok: result.ok, command, output: result.message };
}

/** Text that lets the model see what the user just ran. */
export function shellContext(run: ShellRun): string {
  const output = redact(run.output);
  const clipped =
    output.length > MAX_CONTEXT_CHARS
      ? `${output.slice(0, MAX_CONTEXT_CHARS)}\n[truncated]`
      : output;

  return `[The user ran \`${run.command}\` (${run.ok ? "ok" : "failed"})]\n${clipped}`;
}
