import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { projectTrust } from "../permissions/trust";
import { safeEnv } from "../security/paths";
import { execFileSandboxed } from "../security/sandbox";
import { runDiagnostics } from "../tools/diagnostics/diagnostics";

const TEST_TIMEOUT_MS = 120_000;
const MAX_TEST_LINES = 40;

export const EDIT_TOOLS = new Set([
  "create_file",
  "edit_file",
  "multi_edit_file",
]);

export const MAX_VERIFY_ROUNDS = 2;

export function verifyEnabled(): boolean {
  return process.env.FORGE_VERIFY !== "0";
}

/**
 * Runs project diagnostics after edits. Returns a message to feed back to
 * the model when there are problems, or null when clean/unsupported.
 */
export async function verifyEdits(root: string): Promise<string | null> {
  let report: string;

  try {
    report = await runDiagnostics(root);
  } catch {
    return null;
  }

  // "tsc: no problems found", "... is not installed", "No supported project".
  if (!/: \d+ problem\(s\)/.test(report)) return null;

  return (
    "Automatic check after your edits found problems:\n" +
    report +
    "\nFix them (or explain why they are unrelated), then give your final answer."
  );
}

export function testsEnabled(): boolean {
  return process.env.FORGE_VERIFY_TESTS !== "0";
}

export type TestCommand = { cmd: string; args: string[] };

/** The project's own test command, or null when none is configured. */
export function detectTestCommand(root: string): TestCommand | null {
  const pkg = join(root, "package.json");

  if (existsSync(pkg)) {
    try {
      const test = JSON.parse(readFileSync(pkg, "utf8"))?.scripts?.test;

      // npm init's placeholder is not a real test script.
      if (typeof test === "string" && !/no test specified/.test(test)) {
        return { cmd: "npm", args: ["test", "--silent"] };
      }
    } catch {
      // Unreadable package.json: fall through to other ecosystems.
    }
  }

  if (existsSync(join(root, "go.mod"))) return { cmd: "go", args: ["test", "./..."] };

  if (
    existsSync(join(root, "pytest.ini")) ||
    existsSync(join(root, "tests")) ||
    /\[tool\.pytest/.test(
      existsSync(join(root, "pyproject.toml")) ? readFileSync(join(root, "pyproject.toml"), "utf8") : ""
    )
  ) {
    return { cmd: "python3", args: ["-m", "pytest", "-x", "-q"] };
  }

  return null;
}

export function tailLines(text: string, count = MAX_TEST_LINES): string {
  const lines = text.trim().split("\n");

  return lines.length > count ? `… (${lines.length - count} earlier lines omitted)\n${lines.slice(-count).join("\n")}` : lines.join("\n");
}

/** Runs the project's tests. Returns feedback for the model on failure, else null. */
export function verifyTests(root: string): Promise<string | null> {
  const command = detectTestCommand(root);

  if (!command) return Promise.resolve(null);

  return new Promise((resolve) => {
    execFileSandboxed(
      [command.cmd, ...command.args],
      { cwd: root, timeout: TEST_TIMEOUT_MS, maxBuffer: 8 * 1024 * 1024, encoding: "utf8", env: safeEnv({ CI: "1", NO_COLOR: "1" }) },
      (error, stdout, stderr) => {
        const code = (error as NodeJS.ErrnoException | null)?.code;

        // Missing runner (ENOENT) or timeout: not actionable for the model.
        if (!error || code === "ENOENT" || (error as { killed?: boolean }).killed) {
          resolve(null);
          return;
        }

        resolve(
          `Automatic test run (${command.cmd} ${command.args.join(" ")}) failed after your edits:\n` +
            tailLines(`${stdout}\n${stderr}`) +
            "\nFix the code (not the tests, unless the tests are wrong), then give your final answer."
        );
      }
    );
  });
}

/** Type/compile check first, then the project's tests (trusted projects only). */
export async function verifyAll(root: string): Promise<{ kind: "types" | "tests"; message: string } | null> {
  const types = await verifyEdits(root);

  if (types) return { kind: "types", message: types };

  if (!testsEnabled() || !projectTrust().isTrusted()) return null;

  const tests = await verifyTests(root);

  return tests ? { kind: "tests", message: tests } : null;
}
