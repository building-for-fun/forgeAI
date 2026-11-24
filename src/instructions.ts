import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

// First match wins. AGENTS.md is the canonical name; the others are
// read so repos set up for other assistants work out of the box.
export const PROJECT_INSTRUCTION_FILES = [
  "AGENTS.md",
  "CLAUDE.md",
  ".github/copilot-instructions.md",
];

const MAX_PROJECT_CHARS = 3_000;
const MAX_GLOBAL_CHARS = 1_000;

export type LoadedInstructions = {
  sources: string[];
  text: string;
};

function readIfPresent(path: string, max: number): string | null {
  if (!existsSync(path)) {
    return null;
  }

  try {
    const text = readFileSync(path, "utf8").trim();
    return text ? text.slice(0, max) : null;
  } catch {
    return null;
  }
}

/**
 * Personal instructions (~/.forge/AGENTS.md) plus the project's
 * AGENTS.md (or CLAUDE.md / copilot-instructions). Read on every
 * turn so edits and /init take effect immediately.
 */
export function loadInstructions(
  root = process.cwd(),
  home = homedir(),
  // Untrusted repos could carry instructions that steer the model.
  projectTrusted = true
): LoadedInstructions {
  const sources: string[] = [];
  let text = "";

  const global = readIfPresent(
    join(home, ".forge", "AGENTS.md"),
    MAX_GLOBAL_CHARS
  );

  if (global) {
    sources.push("~/.forge/AGENTS.md");
    text += `\nPersonal instructions:\n${global}\n`;
  }

  for (const file of projectTrusted ? PROJECT_INSTRUCTION_FILES : []) {
    const project = readIfPresent(join(root, file), MAX_PROJECT_CHARS);

    if (project) {
      sources.push(file);
      text += `\nProject instructions (${file}):\n${project}\n`;
      break;
    }
  }

  return { sources, text };
}
