import { glob, lstat } from "node:fs/promises";
import { isSensitivePath } from "../../security/paths";
import { isAbsolute, relative, resolve, sep } from "node:path";

const IGNORED = new Set([
  ".git",
  "node_modules",
  "dist",
  "build",
  "coverage",
  ".next",
  ".turbo",
  ".venv",
]);

const MAX_RESULTS = 200;

function isIgnoredPart(part: string): boolean {
  return IGNORED.has(part) || part.startsWith(".env") || isSensitivePath(part);
}

export async function globFilesTool(
  pattern: string,
  directory = "."
): Promise<string> {
  const root = process.cwd();

  if (isAbsolute(pattern) || pattern.split(/[/\\]/).includes("..")) {
    throw new Error("Pattern must be relative and may not contain '..'");
  }

  if (isAbsolute(directory)) {
    throw new Error("Absolute paths are not allowed");
  }

  const base = resolve(root, directory);
  const rel = relative(root, base);

  if (rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
    throw new Error("Access outside the project is not allowed");
  }

  const parts = rel.split(/[/\\]/).filter(Boolean);

  if (parts.some(isIgnoredPart)) {
    throw new Error("Access to ignored directories is not allowed");
  }

  let current = root;
  for (const part of parts) {
    current = resolve(current, part);
    if ((await lstat(current)).isSymbolicLink()) {
      throw new Error("Symbolic link directories are not allowed");
    }
  }

  const matches: string[] = [];
  let truncated = false;

  for await (const entry of glob(pattern, {
    cwd: base,
    withFileTypes: true,
    exclude: (dirent) => isIgnoredPart(dirent.name),
  })) {
    if (!entry.isFile()) continue;

    const full = resolve(entry.parentPath, entry.name);
    const path = relative(root, full);

    // A pattern can only escape the base through a symlinked directory.
    if (path.startsWith("..") || isAbsolute(path)) continue;
    if (path.split(sep).some(isIgnoredPart)) continue;

    if (matches.length >= MAX_RESULTS) {
      truncated = true;
      break;
    }

    matches.push(path);
  }

  matches.sort();

  return JSON.stringify({ pattern, directory, files: matches, truncated });
}
