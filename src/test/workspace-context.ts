import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, mkdtemp, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  createRuntimeContext,
  createWorkspaceContext,
} from "../core/context";

const root = mkdtempSync(join(tmpdir(), "forge-workspace-context-"));

try {
  const repository = join(root, "repository");
  const nested = join(repository, "packages", "app");
  mkdirSync(nested, { recursive: true });
  execFileSync("git", ["init", "-q"], { cwd: repository });

  const workspace = createWorkspaceContext({ cwd: nested });
  assert.equal(workspace.cwd, nested);
  assert.equal(workspace.projectRoot, repository);
  assert.match(workspace.id, /^workspace:[a-f0-9]{16}$/);
  assert.equal(Object.isFrozen(workspace), true);

  const standalone = join(root, "standalone");
  mkdirSync(standalone);
  const standaloneWorkspace = createWorkspaceContext({ cwd: standalone });
  assert.equal(standaloneWorkspace.cwd, standalone);
  assert.equal(standaloneWorkspace.projectRoot, standalone);
  assert.notEqual(standaloneWorkspace.id, workspace.id);

  const env = { FORGE_HOME: join(root, "forge-home"), FORGE_PROFILE: "general" };
  const runtime = createRuntimeContext({
    id: "runtime:test",
    workspace,
    env,
  });
  env.FORGE_PROFILE = "code";

  assert.equal(runtime.id, "runtime:test");
  assert.equal(runtime.workspace, workspace);
  assert.equal(runtime.environment.forgeHome, join(root, "forge-home"));
  assert.equal(runtime.environment.values.FORGE_PROFILE, "general");
  assert.equal(Object.isFrozen(runtime), true);
  assert.equal(Object.isFrozen(runtime.environment.values), true);

  const secondRuntime = createRuntimeContext({ cwd: standalone, env: {} });
  assert.notEqual(secondRuntime.id, runtime.id);
  assert.notEqual(secondRuntime.workspace.id, runtime.workspace.id);
  assert.equal(secondRuntime.environment.forgeHome.endsWith(".forge"), true);

  console.log("workspace-context: ok");
} finally {
  rmSync(root, { recursive: true, force: true });
}
