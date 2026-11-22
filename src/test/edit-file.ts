
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  mkdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";

import { PermissionManager } from "../permissions/manager";
import { ToolRegistry } from "../tools/registry";
import { editFile } from "../tools/filesystem/edit-file.tool";

async function main() {
  const directory = `forge-edit-test-${randomUUID()}`;
  const absoluteDir = join(process.cwd(), directory);
  const absoluteFile = join(absoluteDir, "sample.ts");
  const relativeFile = `${directory}/sample.ts`;

  await mkdir(absoluteDir);

  try {
    let approvals = 0;

    const deniedRegistry = new ToolRegistry(
      new PermissionManager(async ({ preview }) => {
        approvals++;
        assert.ok(preview.includes("-export const value = 1;"));
        assert.ok(preview.includes("+export const value = 2;"));
        return false;
      })
    );

    deniedRegistry.register(editFile);

    await writeFile(
      absoluteFile,
      "export const value = 1;\n"
    );

    const args = JSON.stringify({
      path: relativeFile,
      oldText: "value = 1",
      newText: "value = 2",
    });

    // 1. Rejection must leave the file unchanged.
    const denied = await deniedRegistry.execute(
      "edit_file",
      args
    );

    assert.equal(denied.status, "rejected");
    assert.equal(approvals, 1);

    assert.equal(
      await readFile(absoluteFile, "utf8"),
      "export const value = 1;\n"
    );

    // 2. A nonexistent match must fail before approval.
    const missing = await deniedRegistry.execute(
      "edit_file",
      JSON.stringify({
        path: relativeFile,
        oldText: "does not exist",
        newText: "replacement",
      })
    );

    assert.equal(missing.status, "error");
    assert.equal(approvals, 1);

    // 3. Ambiguous matches must fail.
    await writeFile(
      absoluteFile,
      "hello hello\n"
    );

    const duplicate = await deniedRegistry.execute(
      "edit_file",
      JSON.stringify({
        path: relativeFile,
        oldText: "hello",
        newText: "goodbye",
      })
    );

    assert.equal(duplicate.status, "error");
    assert.equal(approvals, 1);

    // 4. Approved edit must modify the file.
    await writeFile(
      absoluteFile,
      "export const value = 1;\n"
    );

    const approvedRegistry = new ToolRegistry(
      new PermissionManager(async () => true)
    );

    approvedRegistry.register(editFile);

    const approved = await approvedRegistry.execute(
      "edit_file",
      args
    );

    assert.equal(approved.status, "success");

    assert.equal(
      await readFile(absoluteFile, "utf8"),
      "export const value = 2;\n"
    );

    // 5. Detect changes made while approval is pending.
    await writeFile(
      absoluteFile,
      "export const value = 1;\n"
    );

    const conflictRegistry = new ToolRegistry(
      new PermissionManager(async () => {
        await writeFile(
          absoluteFile,
          "export const externalChange = true;\n"
        );
        return true;
      })
    );

    conflictRegistry.register(editFile);

    const conflict = await conflictRegistry.execute(
      "edit_file",
      args
    );

    assert.equal(conflict.status, "error");
    assert.match(conflict.message, /conflict/i);

    assert.equal(
      await readFile(absoluteFile, "utf8"),
      "export const externalChange = true;\n"
    );

    // 6. Path traversal must fail.
    const unsafe = await approvedRegistry.execute(
      "edit_file",
      JSON.stringify({
        path: "../outside.ts",
        oldText: "hello",
        newText: "goodbye",
      })
    );

    assert.equal(unsafe.status, "error");

    console.log("\nAll edit_file tests passed!");
  } finally {
    await rm(absoluteDir, {
      recursive: true,
      force: true,
    });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
