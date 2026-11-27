import { existsSync, realpathSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

// FORGE_SANDBOX: unset/"on" = confine writes (macOS), "strict" = also block
// the network, "0"/"off" = disabled.
export type SandboxMode = "on" | "strict" | "off";

const SANDBOX_EXEC = "/usr/bin/sandbox-exec";

export function sandboxMode(): SandboxMode {
  const raw = (process.env.FORGE_SANDBOX ?? "on").toLowerCase();

  if (raw === "0" || raw === "off" || raw === "false") return "off";

  return raw === "strict" ? "strict" : "on";
}

export function sandboxAvailable(): boolean {
  return process.platform === "darwin" && existsSync(SANDBOX_EXEC);
}

const real = (path: string): string => {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
};

const quote = (path: string): string => JSON.stringify(path);

// Directories that hold credentials; commands cannot read them.
const SECRET_DIRS = [".aws", ".gnupg", ".kube", ".docker", ".config/gcloud", ".config/gh", ".azure"];

export function sandboxProfile(
  root: string,
  mode: SandboxMode,
  program: string
): string {
  const home = real(homedir());
  const writable = [
    real(root),
    real(tmpdir()),
    "/private/tmp",
    "/private/var/folders",
    join(home, ".npm"),
    join(home, ".cache"),
    join(home, "Library/Caches"),
  ];
  const lines = [
    "(version 1)",
    "(allow default)",
    "(deny file-write*)",
    `(allow file-write* ${writable.map((p) => `(subpath ${quote(p)})`).join(" ")})`,
    '(allow file-write* (literal "/dev/null") (literal "/dev/tty") (literal "/dev/dtracehelper") (regex #"^/dev/ttys[0-9]+$"))',
  ];
  const secret = SECRET_DIRS.map((d) => join(home, d));

  // git needs ~/.ssh for pushes over ssh; everything else does not.
  if (program !== "git" && program !== "ssh") secret.push(join(home, ".ssh"));

  lines.push(`(deny file-read* ${secret.map((p) => `(subpath ${quote(p)})`).join(" ")})`);

  if (mode === "strict") lines.push("(deny network*)");

  return lines.join("\n");
}

// Wrap argv so the command runs inside the sandbox when one is available.
export function sandboxed(
  argv: readonly string[],
  root: string = process.cwd()
): string[] {
  const mode = sandboxMode();

  if (mode === "off" || !sandboxAvailable()) return [...argv];

  return [SANDBOX_EXEC, "-p", sandboxProfile(root, mode, argv[0]), ...argv];
}
