import { existsSync } from "node:fs";
import { join } from "node:path";
import { safeEnv } from "../../security/paths";
import { execFileSandboxed } from "../../security/sandbox";

const MAX_LINES = 40;
const TIMEOUT_MS = 120_000;

type Run = { ok: boolean; output: string; missing?: boolean };

function exec(cmd: string, args: string[], cwd: string): Promise<Run> {
  return new Promise((resolve) => {
    execFileSandboxed(
      [cmd, ...args],
      { cwd, timeout: TIMEOUT_MS, maxBuffer: 8 * 1024 * 1024, encoding: "utf8", env: safeEnv({ NO_COLOR: "1" }) },
      (error, stdout, stderr) => {
        const code = (error as NodeJS.ErrnoException | null)?.code;

        resolve({
          ok: !error,
          output: `${stdout}\n${stderr}`.trim(),
          missing: code === "ENOENT",
        });
      }
    );
  });
}

export type Diagnostic = { file: string; line: number; message: string };

// file(12,5): error TS2322: message
const TSC_LINE = /^(.+?)\((\d+),(\d+)\): (error|warning) (TS\d+): (.*)$/;
// file.go:12:5: message
const COLON_LINE = /^(\.?\.?[\w./\\-]+\.(?:go|rs)):(\d+)(?::\d+)?: (.*)$/;

export function parseDiagnostics(output: string): Diagnostic[] {
  const found: Diagnostic[] = [];

  for (const raw of output.split("\n")) {
    const line = raw.trim();
    const ts = TSC_LINE.exec(line);

    if (ts) {
      found.push({ file: ts[1], line: Number(ts[2]), message: `${ts[5]} ${ts[6]}` });
      continue;
    }

    const other = COLON_LINE.exec(line);

    if (other) found.push({ file: other[1], line: Number(other[2]), message: other[3] });
  }

  return found;
}

export function formatDiagnostics(
  tool: string,
  all: Diagnostic[],
  filter?: string
): string {
  const normalized = filter?.replace(/^\.\//, "").replace(/\/$/, "");
  const shown = normalized
    ? all.filter((d) => d.file === normalized || d.file.startsWith(`${normalized}/`))
    : all;

  if (shown.length === 0) {
    return normalized && all.length > 0
      ? `${tool}: no problems in ${normalized} (${all.length} elsewhere in the project)`
      : `${tool}: no problems found`;
  }

  const lines = shown
    .slice(0, MAX_LINES)
    .map((d) => `${d.file}:${d.line} ${d.message}`);
  const more = shown.length > MAX_LINES ? `\n… and ${shown.length - MAX_LINES} more` : "";

  return `${tool}: ${shown.length} problem(s)\n${lines.join("\n")}${more}`;
}

async function pythonFiles(root: string, filter?: string): Promise<string[]> {
  const listed = await exec(
    "git",
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", filter ?? "."],
    root
  );

  return listed.output.split("\0").map((f) => f.trim()).filter((f) => f.endsWith(".py"));
}

/** Compiler/type-check diagnostics for the project, optionally for one file or directory. */
export async function runDiagnostics(root: string, filter?: string): Promise<string> {
  if (existsSync(join(root, "tsconfig.json"))) {
    const local = join(root, "node_modules", ".bin", "tsc");
    const result = existsSync(local)
      ? await exec(local, ["--noEmit", "--pretty", "false"], root)
      : await exec("npx", ["--no-install", "tsc", "--noEmit", "--pretty", "false"], root);
    const parsed = parseDiagnostics(result.output);

    if (result.missing || (!result.ok && parsed.length === 0 && /not found|could not determine/i.test(result.output))) {
      return "TypeScript is not installed in this project (npm install typescript).";
    }

    return formatDiagnostics("tsc", parsed, filter);
  }

  if (existsSync(join(root, "go.mod"))) {
    const result = await exec("go", ["vet", "./..."], root);

    if (result.missing) return "go is not installed.";

    return formatDiagnostics("go vet", parseDiagnostics(result.output), filter);
  }

  const py = await pythonFiles(root, filter);

  if (py.length > 0) {
    const result = await exec("python3", ["-m", "py_compile", ...py.slice(0, 200)], root);

    if (result.missing) return "python3 is not installed.";

    const problems: Diagnostic[] = [];

    for (const match of result.output.matchAll(/File "([^"]+)", line (\d+)[\s\S]*?\n(\w*Error: .*)/g)) {
      problems.push({ file: match[1], line: Number(match[2]), message: match[3] });
    }

    return formatDiagnostics("py_compile", problems);
  }

  return "No supported project found (looked for tsconfig.json, go.mod, or Python files).";
}
