
import {
  lstat,
  realpath,
  writeFile,
} from "node:fs/promises";
import {
  isAbsolute,
  relative,
  resolve,
  sep,
} from "node:path";

const MAX_CONTENT_BYTES = 16 * 1024;

export async function createFileTool(
  path: string,
  content: string
): Promise<string> {
  const root = await realpath(process.cwd());

  if (!path || isAbsolute(path)) {
    throw new Error("A relative file path is required");
  }

  const parts = path.split(/[/\\]/);

  if (
    parts.some(
      (part) =>
        !part ||
        part === "." ||
        part === ".." ||
        part.startsWith(".")
    )
  ) {
    throw new Error("Invalid or protected path");
  }

  if (
    Buffer.byteLength(content, "utf8") > MAX_CONTENT_BYTES
  ) {
    throw new Error("Proposed content exceeds 16 KB");
  }

  const target = resolve(root, path);
  const rel = relative(root, target);

  if (
    rel === ".." ||
    rel.startsWith(`..${sep}`) ||
    isAbsolute(rel)
  ) {
    throw new Error("Path escapes the project");
  }

  // Every parent directory must already exist.
  // Symlinked parent directories are rejected.
  let current = root;

  for (const part of parts.slice(0, -1)) {
    current = resolve(current, part);

    const info = await lstat(current);

    if (!info.isDirectory() || info.isSymbolicLink()) {
      throw new Error("Parent must be a real directory");
    }
  }

  const parent = await realpath(resolve(target, ".."));
  const parentRel = relative(root, parent);

  if (
    parentRel === ".." ||
    parentRel.startsWith(`..${sep}`) ||
    isAbsolute(parentRel)
  ) {
    throw new Error("Parent escapes the project");
  }

  // Exclusive creation refuses existing files,
  // including an existing symlink at the target.
  await writeFile(target, content, {
    encoding: "utf8",
    flag: "wx",
    mode: 0o644,
  });

  console.log(`[Forge] Created: ${rel}`);

  return `Successfully created ${rel}`;
}
