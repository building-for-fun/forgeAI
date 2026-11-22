
import { writeFile, lstat, realpath } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";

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
  // Reject symlinks, even if they point inside the project.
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

  // Refuse any existing file, including symlinks.
  try {
    await lstat(target);
    throw new Error(`File already exists: ${rel}`);
  } catch (error) {
    if (
      (error as NodeJS.ErrnoException).code !== "ENOENT"
    ) {
      throw error;
    }
  }

  if (!stdin.isTTY || !stdout.isTTY) {
    return "Rejected: interactive approval is unavailable";
  }

  const lines = content.split("\n");

  console.log(`\n[Forge] Proposed new file: ${rel}\n`);
  console.log("--- /dev/null");
  console.log(`+++ b/${rel}`);
  console.log("@@ New file @@");

  for (const line of lines) {
    console.log(`+${line}`);
  }

  const rl = createInterface({
    input: stdin,
    output: stdout,
  });

  let answer: string;

  try {
    answer = await rl.question(
      "\nApply this change? Type yes to approve: "
    );
  } finally {
    rl.close();
  }

  if (answer.trim().toLowerCase() !== "yes") {
    return `Rejected by user: ${rel}. Do not retry.`;
  }

  // wx = exclusive creation.
  // Fails if the file appeared while approval was pending.
  await writeFile(target, content, {
    encoding: "utf8",
    flag: "wx",
    mode: 0o644,
  });

  console.log(`[Forge] Created: ${rel}`);

  return `Successfully created ${rel}`;
}
