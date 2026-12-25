
import { missingPathError } from "./hints";
import { isSensitivePath } from "../../security/paths";
import { execFile } from "node:child_process";
import { realpath, stat } from "node:fs/promises";
import { promisify } from "node:util";
import { isAbsolute, relative, resolve } from "node:path";

const execFileAsync = promisify(execFile);

const MAX_QUERY_LENGTH = 200;
const MAX_OUTPUT_LENGTH = 12_000;
const SEARCH_TIMEOUT_MS = 10_000;
const MAX_BUFFER_SIZE = 128 * 1024;

const NO_MATCHES_MESSAGE =
  "No matches found (fixed-string search, case-sensitive). " +
  "Try a shorter or different term, a likely identifier, " +
  "or glob_files to find files by name.";

const RIPGREP_NOT_FOUND_MESSAGE =
  "Ripgrep (rg) is required for file search but was not found. " +
  "Install it using 'brew install ripgrep' on macOS, " +
  "'sudo apt-get install ripgrep' on Ubuntu/Debian, " +
  "or your operating system's package manager. " +
  "Run 'forge doctor' to verify system dependencies.";

export async function searchFilesTool(
  query: string,
  directory = "."
): Promise<string> {
  // Validate the search query.
  if (!query.trim() || query.length > MAX_QUERY_LENGTH) {
    throw new Error("Invalid search query");
  }

  // Reject absolute paths.
  if (isAbsolute(directory)) {
    throw new Error("Absolute paths are not allowed");
  }

  // Resolve the project root and requested directory.
  const root = await realpath(process.cwd());
  const target = resolve(root, directory);

  const actual = await realpath(target).catch(async (error) => {
    throw await missingPathError(error, directory);
  });

  const rel = relative(root, actual);

  // Prevent access outside the project directory.
  if (
    rel === ".." ||
    rel.startsWith("../") ||
    isAbsolute(rel)
  ) {
    throw new Error("Access outside the project is not allowed");
  }

  // Prevent access to protected paths.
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

  // Ensure the target is a directory.
  if (!(await stat(actual)).isDirectory()) {
    throw new Error("Search path must be a directory");
  }

  try {
    const { stdout } = await execFileAsync(
      "rg",
      [
        // Ignore machine-specific ripgrep configuration.
        "--no-config",

        // Search options.
        "--fixed-strings",
        "--line-number",
        "--no-heading",
        "--color",
        "never",
        "--max-count",
        "5",

        // Exclude environment files.
        "--glob",
        "!**/.env*",

        // Exclude certificates and private keys.
        "--glob",
        "!**/*.{pem,key,p12,pfx,jks,keystore}",

        // Exclude sensitive directories.
        "--glob",
        "!**/{.ssh,.aws,.gnupg,.kube}/**",

        // Exclude sensitive credential files.
        "--glob",
        "!**/{id_rsa,id_ed25519,id_ecdsa,id_dsa,.npmrc,.netrc,.pypirc,.pgpass,.git-credentials}",

        // Exclude dependencies and generated directories.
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

        // Prevent the query from being interpreted as a flag.
        "--",
        query,
        ".",
      ],
      {
        cwd: actual,
        timeout: SEARCH_TIMEOUT_MS,
        maxBuffer: MAX_BUFFER_SIZE,
      }
    );

    return stdout.slice(0, MAX_OUTPUT_LENGTH) || NO_MATCHES_MESSAGE;
  } catch (error) {
    const err = error as {
      code?: number | string;
      stdout?: string;
      message?: string;
      killed?: boolean;
      signal?: string;
    };

    // Ripgrep is not installed or unavailable on PATH.
    if (err.code === "ENOENT") {
      throw new Error(RIPGREP_NOT_FOUND_MESSAGE);
    }

    // Ripgrep exits with code 1 when nothing matches.
    if (err.code === 1) {
      return NO_MATCHES_MESSAGE;
    }

    // Handle searches exceeding the configured output buffer.
    if (err.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") {
      throw new Error(
        "Search exceeded the maximum output buffer. " +
        "Try a more specific query or a narrower directory."
      );
    }

    // Handle terminated or timed-out searches.
    if (err.killed && err.signal === "SIGTERM") {
      throw new Error(
        "Search was terminated or timed out. " +
        "Try a more specific query or a smaller directory."
      );
    }

    // Preserve unexpected error details.
    throw new Error(
      `Search failed: ${err.message ?? String(error)}`
    );
  }
}
