
import { readFile } from "node:fs/promises";
import { missingPathError } from "./hints";
import { isSensitivePath } from "../../security/paths";
import { isAbsolute, relative, resolve } from "node:path";

export async function readFileTool(
  path: string,
  startLine?: number,
  endLine?: number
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

  const content = await readFile(fullPath, "utf8").catch(async (error) => {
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
