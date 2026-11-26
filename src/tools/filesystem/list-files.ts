
import { missingPathError } from "./hints";
import { isSensitivePath } from "../../security/paths";
import { readdir } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";

const IGNORED = new Set([
  ".git",
  "node_modules",
  "dist",
  "build",
  "coverage",
  ".next",
  ".turbo",
  ".env",
  ".venv",
]);

const MAX_FILES = 200;
const MAX_DEPTH = 6;

export async function listFilesTool(
  directory = "."
): Promise<string> {
  const root = process.cwd();

  if (isAbsolute(directory)) {
    throw new Error("Absolute paths are not allowed");
  }

  const target = resolve(root, directory);
  const rel = relative(root, target);

  if (
    rel === ".." ||
    rel.startsWith("../") ||
    isAbsolute(rel)
  ) {
    throw new Error("Access outside the project is not allowed");
  }

  const files: string[] = [];
  let truncated = false;

  async function walk(path: string, depth: number) {
    if (files.length >= MAX_FILES) {
      truncated = true;
      return;
    }

    const entries = await readdir(path, {
      withFileTypes: true,
    });

    entries.sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      if (files.length >= MAX_FILES) {
        truncated = true;
        break;
      }

      if (
        IGNORED.has(entry.name) ||
        entry.name.startsWith(".env") ||
        isSensitivePath(entry.name)
      ) {
        continue;
      }

      // Never follow symbolic links.
      if (entry.isSymbolicLink()) {
        continue;
      }

      const fullPath = resolve(path, entry.name);

      if (entry.isDirectory()) {
        if (depth < MAX_DEPTH) {
          await walk(fullPath, depth + 1);
        } else {
          truncated = true;
        }
      } else if (entry.isFile()) {
        files.push(relative(root, fullPath));
      }
    }
  }

  // Check every component of the requested path.
  // This prevents traversing through ignored directories.
  const parts = rel.split(/[/\\]/).filter(Boolean);

  if (
    parts.some(
      (part) =>
        IGNORED.has(part) ||
        part.startsWith(".env") ||
        isSensitivePath(part)
    )
  ) {
    throw new Error("Access to ignored directories is not allowed");
  }

  // Refuse symlinks in the requested directory path.
  const { lstat } = await import("node:fs/promises");
  let current = root;

  try {
    for (const part of parts) {
      current = resolve(current, part);

      if ((await lstat(current)).isSymbolicLink()) {
        throw new Error("Symbolic link directories are not allowed");
      }
    }

    await walk(target, 0);
  } catch (error) {
    throw await missingPathError(error, directory);
  }

  return JSON.stringify({
    directory,
    files,
    truncated,
  });
}
