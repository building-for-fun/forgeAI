import { execFile } from "node:child_process";

const MAX_OUTPUT_CHARS = 8_000;

export type CommandResult = { ok: boolean; output: string };

export function run(
  program: "git" | "gh",
  args: string[],
  timeout = 30_000
): Promise<CommandResult> {
  return new Promise((resolve) => {
    execFile(
      program,
      program === "git" ? ["--no-optional-locks", ...args] : args,
      {
        cwd: process.cwd(),
        timeout,
        maxBuffer: 1024 * 1024,
        encoding: "utf8",
        // Never block on credential or editor prompts.
        env: {
          ...process.env,
          GIT_TERMINAL_PROMPT: "0",
          GIT_LITERAL_PATHSPECS: "1",
          GIT_EDITOR: "true",
          GH_PROMPT_DISABLED: "1",
          NO_COLOR: "1",
        },
      },
      (error, stdout, stderr) => {
        const text = [stdout, stderr].filter(Boolean).join("\n").trim();
        const output =
          text.length > MAX_OUTPUT_CHARS
            ? text.slice(0, MAX_OUTPUT_CHARS) + "\n[output truncated]"
            : text;

        if (error && (error as NodeJS.ErrnoException).code === "ENOENT") {
          resolve({ ok: false, output: `${program} is not installed or not on PATH` });
        } else {
          resolve({ ok: !error, output: output || (error ? error.message : "") });
        }
      }
    );
  });
}

export async function mustRun(
  program: "git" | "gh",
  args: string[],
  timeout?: number
): Promise<string> {
  const result = await run(program, args, timeout);

  if (!result.ok) {
    throw new Error(result.output || `${program} ${args[0]} failed`);
  }

  return result.output;
}

export async function currentBranch(): Promise<string> {
  return (await mustRun("git", ["branch", "--show-current"])).trim();
}

/** Default branch name from origin/HEAD, falling back to main/master. */
export async function defaultBranches(): Promise<Set<string>> {
  const names = new Set(["main", "master"]);
  const head = await run("git", ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]);

  if (head.ok) names.add(head.output.trim().replace(/^origin\//, ""));

  return names;
}

// Files that commonly hold secrets are never staged by Forge.
const SECRET_PATTERNS = [
  /(^|\/)\.env(\.|$)/,
  /(^|\/)id_(rsa|dsa|ecdsa|ed25519)/,
  /\.(pem|key|p12|pfx)$/,
  /(^|\/)\.(npmrc|netrc|pypirc)$/,
  /(^|\/)credentials(\.json)?$/,
];

export function validatePaths(paths: string[]): void {
  for (const path of paths) {
    if (
      !path ||
      path.startsWith("-") ||
      path.startsWith("/") ||
      path.startsWith(":") ||
      path.split(/[/\\]/).includes("..")
    ) {
      throw new Error(`Invalid path: ${path}`);
    }

    if (SECRET_PATTERNS.some((pattern) => pattern.test(path))) {
      throw new Error(`Refusing to stage a file that may hold secrets: ${path}`);
    }
  }
}

/** Expands pathspecs (directories included) to the real changed files and re-checks them. */
export async function expandChangedFiles(paths: string[]): Promise<string[]> {
  const out = await mustRun("git", [
    "ls-files", "-m", "-o", "-d", "--exclude-standard", "-z", "--", ...paths,
  ]);
  const files = [...new Set(out.split("\0").map((f) => f.trim()).filter(Boolean))];

  validatePaths(files);

  if (out.endsWith("[output truncated]")) {
    throw new Error("Too many changed files to verify; pass fewer, specific files");
  }

  return files;
}
