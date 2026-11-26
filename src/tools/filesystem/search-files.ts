
import { missingPathError } from "./hints";
import { isSensitivePath } from "../../security/paths";
import { execFile } from "node:child_process";
import { realpath, stat } from "node:fs/promises";
import { promisify } from "node:util";
import { isAbsolute, relative, resolve } from "node:path";

const execFileAsync = promisify(execFile);

export async function searchFilesTool(
  query: string,
  directory = "."
): Promise<string> {
  if (!query.trim() || query.length > 200) {
    throw new Error("Invalid search query");
  }

  if (isAbsolute(directory)) {
    throw new Error("Absolute paths are not allowed");
  }

  const root = await realpath(process.cwd());
  const target = resolve(root, directory);
  const actual = await realpath(target).catch(async (error) => {
    throw await missingPathError(error, directory);
  });
  const rel = relative(root, actual);

  if (
    rel === ".." ||
    rel.startsWith("../") ||
    isAbsolute(rel)
  ) {
    throw new Error("Access outside the project is not allowed");
  }

  const parts = relative(root, target).split(/[/\\]/);

  if (
    parts.some(
      (part) =>
        part === ".git" ||
        part === "node_modules" ||
        part.startsWith(".env")
    ) ||
    isSensitivePath(parts.join("/"))
  ) {
    throw new Error("Protected path");
  }

  if (!(await stat(actual)).isDirectory()) {
    throw new Error("Search path must be a directory");
  }

  try {
    const { stdout } = await execFileAsync(
      "rg",
      [
        "--fixed-strings",
        "--line-number",
        "--no-heading",
        "--color",
        "never",
        "--max-count",
        "5",
        "--glob",
        "!**/.env*",
        "--glob",
        "!**/*.{pem,key,p12,pfx,jks,keystore}",
        "--glob",
        "!**/{.ssh,.aws,.gnupg,.kube}/**",
        "--glob",
        "!**/{id_rsa,id_ed25519,id_ecdsa,id_dsa,.npmrc,.netrc,.pypirc,.pgpass,.git-credentials}",
        "--glob",
        "!**/node_modules/**",
        "--glob",
        "!**/.git/**",
        "--glob",
        "!**/dist/**",
        "--glob",
        "!**/coverage/**",
        "--glob",
        "!**/build/**",
        "--",
        query,
        ".",
      ],
      {
        cwd: actual,
        timeout: 10_000,
        maxBuffer: 128 * 1024,
      }
    );

    return stdout.slice(0, 12_000) || "No matches found (fixed-string search, case-sensitive). Try a shorter or different term, a likely identifier, or glob_files to find files by name.";
  } catch (error) {
    const err = error as {
      code?: number | string;
      stdout?: string;
      message?: string;
    };

    // Ripgrep exits with code 1 when nothing matches.
    if (err.code === 1) {
      return "No matches found (fixed-string search, case-sensitive). Try a shorter or different term, a likely identifier, or glob_files to find files by name.";
    }

    throw new Error(`Search failed: ${err.message}`);
  }
}
