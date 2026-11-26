import { readdir } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";

/** Turns a missing-path error into one that tells the model what to try next. */
export async function missingPathError(
  error: unknown,
  path: string
): Promise<Error> {
  const code = (error as NodeJS.ErrnoException)?.code;

  if (code !== "ENOENT" && code !== "ENOTDIR" && code !== "EISDIR") {
    return error instanceof Error ? error : new Error(String(error));
  }

  if (code === "EISDIR") {
    return new Error(`${path} is a directory; use list_files to see its contents.`);
  }

  const wanted = basename(path).toLowerCase();
  let similar: string[] = [];

  try {
    const entries = await readdir(resolve(process.cwd(), dirname(path)));

    similar = entries
      .filter((name) => {
        const n = name.toLowerCase();
        return n.includes(wanted) || wanted.includes(n) || n.split(".")[0] === wanted.split(".")[0];
      })
      .slice(0, 5)
      .map((name) => (dirname(path) === "." ? name : `${dirname(path)}/${name}`));
  } catch {
    // Parent directory is missing too.
  }

  return new Error(
    `${path} does not exist.` +
      (similar.length
        ? ` Similar paths: ${similar.join(", ")}.`
        : " Find the real path with glob_files (by name) or search_files (by content) instead of guessing.")
  );
}
