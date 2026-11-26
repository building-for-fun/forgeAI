import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { limits } from "./session/limits";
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

const ENTRY_NAME =
  /(^|\/)(main|app|index|cli|server|router|routes|commands?|keymap|keys|keybindings?|input|handlers?|config|settings)\.[a-z]+$/i;

/** Likely entry points and "where things live" files, with sizes. */
async function projectMap(
  root: string,
  files: string[]
): Promise<string | null> {
  const picked = new Set<string>();

  try {
    const pkg = JSON.parse((await head(root, "package.json", 20_000)) ?? "");
    const bins =
      typeof pkg.bin === "string" ? [pkg.bin] : Object.values(pkg.bin ?? {});

    for (const target of [pkg.main, ...bins] as unknown[]) {
      if (typeof target === "string") picked.add(target.replace(/^\.\//, ""));
    }

    for (const command of Object.values(pkg.scripts ?? {})) {
      for (const match of String(command).matchAll(/[\w./-]+\.(?:[cm]?[jt]s|py)\b/g)) {
        picked.add(match[0].replace(/^\.\//, ""));
      }
    }
  } catch {
    // No package.json.
  }

  for (const file of files) {
    if (ENTRY_NAME.test(file) && file.split("/").length <= 4) picked.add(file);
  }

  const lines: string[] = [];

  for (const file of [...picked].slice(0, 25)) {
    const text = await head(root, file, 1_000_000);

    if (text) {
      lines.push(`${file} (${text.split("\n").length} lines)`);
    }
  }

  return lines.length ? lines.join("\n") : null;
}

/**
 * Builds the /init prompt. The repository facts are gathered up front
 * so a small model only has to write the file instead of exploring.
 */
export async function buildInitPrompt(
  root = process.cwd(),
  // The system prompt and tool schemas share the request budget, so the
  // facts must leave room for them or the context is "full" before any work.
  maxChars = Math.max(2_500, Math.floor(limits.maxRequestChars * 0.4))
): Promise<string> {
  const files = await listProjectFiles(root);
  const existing = await head(root, "AGENTS.md", 1_500);
  const sections: string[] = [];
  const treeCount = Math.min(files.length, maxChars > 6_000 ? MAX_TREE_FILES : 25);

  const map = await projectMap(root, files);

  if (map) {
    sections.push(`Likely entry points and key files:\n${map}`);
  }

  sections.push(
    `Files (${treeCount} of ${files.length}):\n` +
      files.slice(0, treeCount).join("\n")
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

  const head_ = (
    "Set up this repository for AI coding agents by writing AGENTS.md.\n" +
    task +
    "\n\nAGENTS.md must be concise (under 60 lines) and contain only " +
    "things specific to THIS repo that are not obvious from a single " +
    "file:\n" +
    "- Build, test and lint commands (only ones evidenced below), " +
    "including how to run a single test.\n" +
    "- Architecture: the big picture across files and directories.\n" +
    "- A short 'Where things live' map: entry points and the file that " +
    "handles each concern (e.g. keyboard input, commands, config, " +
    "tools), taken from the entry points below, so agents can skip " +
    "exploring.\n" +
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
    "Repository facts:\n\n"
  );

  // Sections are in priority order; keep what fits, clipping the last.
  let remaining = Math.max(0, maxChars - head_.length);
  const kept: string[] = [];

  for (const section of sections) {
    if (remaining < 200) break;

    const text = section.slice(0, remaining);

    kept.push(text);
    remaining -= text.length + 2;
  }

  return head_ + kept.join("\n\n");
}
