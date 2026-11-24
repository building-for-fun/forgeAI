import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { listProjectFiles } from "./tui/files";

const MAX_TREE_FILES = 60;
const MANIFESTS = [
  "pyproject.toml",
  "go.mod",
  "Cargo.toml",
  "Makefile",
  "pom.xml",
  "Gemfile",
];
const EXISTING_INSTRUCTIONS = [
  "CLAUDE.md",
  ".cursorrules",
  ".github/copilot-instructions.md",
  "CONVENTIONS.md",
  ".windsurfrules",
];

async function head(
  root: string,
  file: string,
  max: number
): Promise<string | null> {
  try {
    const text = (await readFile(join(root, file), "utf8")).trim();
    return text ? text.slice(0, max) : null;
  } catch {
    return null;
  }
}

async function packageSummary(root: string): Promise<string | null> {
  const raw = await head(root, "package.json", 20_000);

  if (!raw) {
    return null;
  }

  try {
    const pkg = JSON.parse(raw);

    return JSON.stringify(
      {
        name: pkg.name,
        type: pkg.type,
        bin: pkg.bin,
        scripts: pkg.scripts,
        dependencies: Object.keys(pkg.dependencies ?? {}),
        devDependencies: Object.keys(pkg.devDependencies ?? {}),
        engines: pkg.engines,
      },
      null,
      2
    );
  } catch {
    return raw.slice(0, 1_500);
  }
}

/**
 * Builds the /init prompt. The repository facts are gathered up front
 * so a small model only has to write the file instead of exploring.
 */
export async function buildInitPrompt(
  root = process.cwd()
): Promise<string> {
  const files = await listProjectFiles(root);
  const existing = await head(root, "AGENTS.md", 3_000);
  const sections: string[] = [];

  sections.push(
    `Files (${Math.min(files.length, MAX_TREE_FILES)} of ${files.length}):\n` +
      files.slice(0, MAX_TREE_FILES).join("\n")
  );

  const pkg = await packageSummary(root);

  if (pkg) {
    sections.push(`package.json (summary):\n${pkg}`);
  }

  for (const file of MANIFESTS) {
    const text = await head(root, file, 1_000);

    if (text) {
      sections.push(`${file}:\n${text}`);
    }
  }

  const readme =
    (await head(root, "README.md", 1_000)) ??
    (await head(root, "Readme.md", 1_000));

  if (readme) {
    sections.push(`README (start):\n${readme}`);
  }

  for (const file of EXISTING_INSTRUCTIONS) {
    const text = await head(root, file, 1_000);

    if (text) {
      sections.push(
        `Existing ${file} (incorporate the important parts):\n${text}`
      );
    }
  }

  const task = existing
    ? "AGENTS.md already exists. Compare it with the repository facts " +
      "below and improve it with edit_file (keep what is still " +
      "correct; fix or add what is missing). Current AGENTS.md:\n" +
      existing
    : "AGENTS.md does not exist yet. Create it with create_file " +
      "(path: AGENTS.md).";

  return (
    "Set up this repository for AI coding agents by writing AGENTS.md.\n" +
    task +
    "\n\nAGENTS.md must be concise (under 60 lines) and contain only " +
    "things specific to THIS repo that are not obvious from a single " +
    "file:\n" +
    "- Build, test and lint commands (only ones evidenced below), " +
    "including how to run a single test.\n" +
    "- Architecture: the big picture across files and directories.\n" +
    "- Conventions and gotchas unique to this codebase.\n" +
    (existing
      ? "To edit: pick ONE short exact line from the current AGENTS.md " +
        "as oldText and set newText to that line plus your additions " +
        "(one edit_file call is enough).\n"
      : "") +
    "Do not include generic advice or invent commands. The facts below " +
    "are enough: do NOT explore with tools. Call " +
    (existing ? "edit_file" : "create_file") +
    " immediately.\n\n" +
    "Repository facts:\n\n" +
    sections.join("\n\n")
  );
}
