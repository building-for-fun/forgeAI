
import { readFile, open, realpath } from "node:fs/promises";
import { missingPathError } from "./hints";
import { isSensitivePath } from "../../security/paths";
import { isAbsolute, relative, resolve, sep } from "node:path";

export async function readFileTool(
  path: string,
  startLine?: number,
  endLine?: number,
  maxBytes?: number
): Promise<string> {
  const root = process.cwd();

  if (isAbsolute(path)) {
    throw new Error("Absolute paths are not allowed");
  }

  const fullPath = resolve(root, path);
  const relativePath = relative(root, fullPath);

  if (
    relativePath === ".." ||
    relativePath.startsWith("../") ||
    isAbsolute(relativePath)
  ) {
    throw new Error("Access outside the project is not allowed");
  }

  if (isSensitivePath(relativePath)) {
    throw new Error("Access to sensitive project files is not allowed");
  }

  const content = await (async () => {
    if (maxBytes === undefined) return readFile(fullPath, "utf8");
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > 262144) {
      throw new Error("Invalid bounded read size");
    }
    const actualRoot = await realpath(root);
    const actual = await realpath(fullPath);
    const rel = relative(actualRoot, actual);
    if (rel === ".." || rel.startsWith(".." + sep) || isAbsolute(rel) ||
        isSensitivePath(rel) || rel !== relativePath) {
      throw new Error("Bounded read requires a non-symlink project file");
    }
    const file = await open(actual, "r");
    try {
      const info = await file.stat();
      if (!info.isFile() || info.size > maxBytes) throw new Error("File exceeds bounded read limit or is not a regular file");
      const buffer = Buffer.alloc(maxBytes + 1);
      let offset = 0;
      while (offset < buffer.length) {
        const { bytesRead } = await file.read(buffer, offset, buffer.length - offset, offset);
        if (!bytesRead) break;
        offset += bytesRead;
      }
      if (offset > maxBytes) throw new Error("File exceeds bounded read limit");
      return buffer.subarray(0, offset).toString("utf8");
    } finally {
      await file.close();
    }
  })().catch(async (error) => {
    throw await missingPathError(error, path);
  });

  if (startLine === undefined && endLine === undefined) {
    return content;
  }

  const lines = content.split("\n");
  const start = Math.max(1, startLine ?? 1);
  const end = Math.min(lines.length, endLine ?? lines.length);

  if (start > end) {
    throw new Error(
      `Invalid line range ${start}-${end} (file has ${lines.length} lines)`
    );
  }

  return (
    `Lines ${start}-${end} of ${lines.length}:\n` +
    lines
      .slice(start - 1, end)
      .map((line, i) => `${start + i}: ${line}`)
      .join("\n")
  );
}
