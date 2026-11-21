
import { readFile } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";

export async function readFileTool(path: string): Promise<string> {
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

  if (
    relativePath === ".env" ||
    relativePath.startsWith(".env.") ||
    relativePath === ".git" ||
    relativePath.startsWith(".git/")
  ) {
    throw new Error("Access to sensitive project files is not allowed");
  }

  return readFile(fullPath, "utf8");
}
