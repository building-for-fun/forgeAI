import { lstat, realpath, unlink } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";

export async function resolveDeletable(path: string): Promise<string> {
  const root = await realpath(process.cwd());

  if (!path || isAbsolute(path)) {
    throw new Error("A relative file path is required");
  }

  const parts = path.split(/[/\\]/);

  if (
    parts.some(
      (p) => !p || p === "." || p === ".." || p.startsWith(".")
    )
  ) {
    throw new Error("Invalid or protected path");
  }

  const target = resolve(root, path);
  const rel = relative(root, target);

  if (rel.startsWith(`..${sep}`) || rel === ".." || isAbsolute(rel)) {
    throw new Error("Path escapes the project");
  }

  const info = await lstat(target);

  if (!info.isFile()) {
    throw new Error("Only regular files can be deleted");
  }

  const real = await realpath(target);
  const realRel = relative(root, real);

  if (realRel.startsWith(`..${sep}`) || realRel === "..") {
    throw new Error("Path escapes the project");
  }

  return target;
}

export async function deleteFileTool(path: string): Promise<string> {
  const target = await resolveDeletable(path);
  await unlink(target);
  console.log(`[Forge] Deleted: ${path}`);
  return `Successfully deleted ${path}`;
}
