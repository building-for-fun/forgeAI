import { runDiagnostics } from "../tools/diagnostics/diagnostics";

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
