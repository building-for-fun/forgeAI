import fs from "node:fs/promises";

export async function readFileTool(path: string) {
  try {
    const content = await fs.readFile(path, "utf-8");

    return content;
  } catch (error) {
    return `Error reading file: ${String(error)}`;
  }
}