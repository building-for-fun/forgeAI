import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

/**
 * Canonical project scope used by one Forge session.
 *
 * This is deliberately data-only: consumers must pass it to services rather
 * than changing process.cwd() to make ambient path resolution appear scoped.
 */
export interface WorkspaceContext {
  readonly id: string;
  /** Canonical existing directory from which the user selected the workspace. */
  readonly cwd: string;
  /** Canonical Git root, or cwd when the directory is not inside a Git repo. */
  readonly projectRoot: string;
}

/** Process configuration captured at runtime construction, not per turn. */
export interface RuntimeEnvironment {
  readonly values: Readonly<Record<string, string | undefined>>;
  readonly forgeHome: string;
}

export interface RuntimeContext {
  readonly id: string;
  readonly createdAt: Date;
  readonly workspace: WorkspaceContext;
  readonly environment: RuntimeEnvironment;
}

export interface CreateWorkspaceContextOptions {
  cwd?: string;
}

export interface CreateRuntimeContextOptions {
  id?: string;
  workspace?: WorkspaceContext;
  cwd?: string;
  env?: NodeJS.ProcessEnv;
}

function canonicalProjectRoot(cwd: string): string {
  try {
    const root = execFileSync("git", ["rev-parse", "--show-toplevel"], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 3_000,
    }).trim();

    return root ? realpathSync(root) : cwd;
  } catch {
    return cwd;
  }
}

/**
 * Resolve a workspace once. All filesystem-facing Core operations should use
 * the returned paths instead of consulting process.cwd() during execution.
 */
export function createWorkspaceContext(
  options: CreateWorkspaceContextOptions = {}
): WorkspaceContext {
  const cwd = realpathSync(resolve(options.cwd ?? process.cwd()));
  const projectRoot = canonicalProjectRoot(cwd);
  const digest = createHash("sha256").update(projectRoot).digest("hex").slice(0, 16);

  return Object.freeze({
    id: `workspace:${digest}`,
    cwd,
    projectRoot,
  });
}

/**
 * Capture runtime identity and environment in one immutable context.
 * Workspace resolution is performed at construction time only.
 */
export function createRuntimeContext(
  options: CreateRuntimeContextOptions = {}
): RuntimeContext {
  const values = Object.freeze({ ...(options.env ?? process.env) });
  const workspace = options.workspace ?? createWorkspaceContext({ cwd: options.cwd });
  const forgeHome = values.FORGE_HOME || join(homedir(), ".forge");

  return Object.freeze({
    id: options.id ?? `runtime:${randomUUID()}`,
    createdAt: new Date(),
    workspace,
    environment: Object.freeze({ values, forgeHome }),
  });
}
