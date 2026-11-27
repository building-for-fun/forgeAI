import {
  execFile,
  spawnSync,
  type ExecFileException,
  type ExecFileOptionsWithStringEncoding,
} from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

// FORGE_SANDBOX: unset/"on" = confine writes and hide credentials,
// "strict" = also block the network, "0"/"off" = disabled.
// FORGE_SANDBOX_REQUIRED=1: refuse to run commands when no sandbox works,
// instead of falling back to running them unconfined.
export type SandboxMode = "on" | "strict" | "off";
export type SandboxBackend = "seatbelt" | "bwrap";

const SANDBOX_EXEC = "/usr/bin/sandbox-exec";

export function sandboxMode(): SandboxMode {
  const raw = (process.env.FORGE_SANDBOX ?? "on").toLowerCase();

  if (raw === "0" || raw === "off" || raw === "false") return "off";

  return raw === "strict" ? "strict" : "on";
}

let probed: SandboxBackend | null | undefined;

function works(cmd: string, args: string[]): boolean {
  try {
    return spawnSync(cmd, args, { stdio: "ignore", timeout: 5000 }).status === 0;
  } catch {
    return false;
  }
}

// Detects a usable backend once. bwrap can be installed but unusable
// (unprivileged user namespaces disabled), so it is actually exercised.
export function sandboxBackend(): SandboxBackend | null {
  if (probed !== undefined) return probed;

  if (process.platform === "darwin" && existsSync(SANDBOX_EXEC)) {
    probed = works(SANDBOX_EXEC, ["-p", "(version 1)(allow default)", "/usr/bin/true"])
      ? "seatbelt"
      : null;
  } else if (process.platform === "linux") {
    probed = works("bwrap", ["--ro-bind", "/", "/", "true"]) ? "bwrap" : null;
  } else {
    probed = null;
  }

  return probed;
}

let netProbed: boolean | undefined;

// Can this backend cut off the network? (bwrap needs CAP_NET_ADMIN for the
// loopback inside a new network namespace, which some containers lack.)
function canBlockNetwork(backend: SandboxBackend): boolean {
  if (backend === "seatbelt") return true;

  netProbed ??= works("bwrap", ["--ro-bind", "/", "/", "--unshare-net", "true"]);

  return netProbed;
}

// The backend to use for this mode, or null when it cannot be honoured.
function usableBackend(mode: SandboxMode): SandboxBackend | null {
  const backend = sandboxBackend();

  return backend && (mode !== "strict" || canBlockNetwork(backend)) ? backend : null;
}

export function sandboxAvailable(): boolean {
  return sandboxBackend() !== null;
}

// Human-readable state for /setup, docs and warnings.
export function sandboxStatus(): string {
  const mode = sandboxMode();

  if (mode === "off") return "off (FORGE_SANDBOX=0)";

  const backend = usableBackend(mode);

  if (!backend) {
    if (mode === "strict" && sandboxBackend()) {
      return "unavailable: this environment cannot block the network" +
        (process.env.FORGE_SANDBOX_REQUIRED === "1" ? "; commands are refused" : "; using write confinement only");
    }

    return process.env.FORGE_SANDBOX_REQUIRED === "1"
      ? "unavailable: commands are refused (FORGE_SANDBOX_REQUIRED=1)"
      : "unavailable: commands run unconfined" +
          (process.platform === "linux" ? " (needs bubblewrap and unprivileged user namespaces)" : "");
  }

  return `${backend}${mode === "strict" ? ", network blocked" : ""}`;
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

function secretDirs(home: string, program: string): string[] {
  const dirs = SECRET_DIRS.map((d) => join(home, d));

  // git needs ~/.ssh for pushes over ssh; everything else does not.
  if (program !== "git" && program !== "ssh") dirs.push(join(home, ".ssh"));

  return dirs;
}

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

  const secret = secretDirs(home, program);
  lines.push(`(deny file-read* ${secret.map((p) => `(subpath ${quote(p)})`).join(" ")})`);

  if (mode === "strict") lines.push("(deny network*)");

  return lines.join("\n");
}

// bubblewrap: the whole filesystem read-only, a few writable binds, and
// tmpfs over credential directories that exist.
export function bwrapArgs(
  root: string,
  mode: SandboxMode,
  program: string,
  exists: (path: string) => boolean = existsSync
): string[] {
  const home = real(homedir());
  const args = [
    "--ro-bind", "/", "/",
    "--dev", "/dev",
    "--proc", "/proc",
    "--bind", real(root), real(root),
    "--bind-try", real(tmpdir()), real(tmpdir()),
    "--bind-try", "/tmp", "/tmp",
    "--bind-try", "/var/tmp", "/var/tmp",
    "--bind-try", join(home, ".npm"), join(home, ".npm"),
    "--bind-try", join(home, ".cache"), join(home, ".cache"),
  ];

  for (const dir of secretDirs(home, program)) {
    if (exists(dir)) args.push("--tmpfs", dir);
  }

  args.push("--unshare-pid", "--die-with-parent", "--new-session");

  if (mode === "strict") args.push("--unshare-net");

  return args;
}

let warned = false;

function warnOnce(message: string): void {
  if (warned) return;

  warned = true;
  console.error(`[Forge] Warning: ${message}.`);
}

// Wrap argv so the command runs inside the sandbox when one is available.
export function sandboxed(
  argv: readonly string[],
  root: string = process.cwd()
): string[] {
  let mode = sandboxMode();

  if (mode === "off") return [...argv];

  // Strict without network isolation: keep write confinement, say so once.
  if (mode === "strict" && sandboxBackend() && !usableBackend(mode)) {
    if (process.env.FORGE_SANDBOX_REQUIRED === "1") {
      throw new Error(
        "FORGE_SANDBOX=strict needs network isolation, which this environment " +
          "does not allow; command not run."
      );
    }

    warnOnce("network cannot be blocked here; using write confinement only");
    mode = "on";
  }

  const backend = usableBackend(mode);

  if (!backend) {
    if (process.env.FORGE_SANDBOX_REQUIRED === "1") {
      throw new Error(
        "No working sandbox on this machine and FORGE_SANDBOX_REQUIRED=1; " +
          "command not run. " +
          (process.platform === "linux"
            ? "Install bubblewrap (bwrap) and enable unprivileged user namespaces."
            : "Sandboxing is only supported on macOS and Linux.")
      );
    }

    warnOnce(`no OS sandbox available (${sandboxStatus()}); approved commands run without confinement`);

    return [...argv];
  }

  if (backend === "seatbelt") {
    return [SANDBOX_EXEC, "-p", sandboxProfile(root, mode, argv[0]), ...argv];
  }

  return ["bwrap", ...bwrapArgs(root, mode, argv[0]), "--", ...argv];
}

const MISSING_PROGRAM = /^(sandbox-exec|bwrap): execvp/m;

// execFile that runs the command in the sandbox. A program that does not
// exist is reported as ENOENT, exactly as without the wrapper.
export function execFileSandboxed(
  argv: readonly string[],
  options: ExecFileOptionsWithStringEncoding,
  callback: (error: ExecFileException | null, stdout: string, stderr: string) => void
): void {
  const [program, ...args] = sandboxed(argv, options.cwd ? String(options.cwd) : undefined);
  const wrapped = program !== argv[0];

  execFile(program, args, options, (error, stdout, stderr) => {
    if (error && wrapped && typeof error.code === "number" && MISSING_PROGRAM.test(stderr)) {
      error.code = "ENOENT";
    }

    callback(error, stdout, stderr);
  });
}
