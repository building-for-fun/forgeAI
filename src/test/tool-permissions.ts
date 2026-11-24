
import assert from "node:assert/strict";
import { z } from "zod";

import { PermissionManager } from "../permissions/manager";
import { ToolRegistry } from "../tools/registry";
import {
  defineTool,
  success,
} from "../tools/types";

async function main() {
  let writeExecutions = 0;
  let executeExecutions = 0;
  let approvalRequests = 0;

  // Always deny approval during this test.
  const permissions = new PermissionManager(
    async () => {
      approvalRequests++;
      return false;
    }
  );

  const registry = new ToolRegistry(permissions);

  registry.register(
    defineTool({
      name: "test_write",
      description: "Test a write operation",
      access: "write",

      schema: z.strictObject({
        content: z.string(),
      }),

      preview({ content }) {
        return `Proposed content:\n${content}`;
      },

      async execute() {
        writeExecutions++;
        return success("Written");
      },
    })
  );

  registry.register(
    defineTool({
      name: "test_execute",
      description: "Test command execution",
      access: "execute",

      schema: z.strictObject({}),

      async execute() {
        executeExecutions++;
        return success("Executed");
      },
    })
  );

  // Invalid arguments must be rejected
  // before the approval handler is called.
  const invalid = await registry.execute(
    "test_write",
    '{"content":123}'
  );

  assert.equal(invalid.status, "error");
  assert.equal(approvalRequests, 0);
  assert.equal(writeExecutions, 0);

  // Valid write request, but approval denied.
  const deniedWrite = await registry.execute(
    "test_write",
    '{"content":"hello"}'
  );

  assert.equal(deniedWrite.status, "rejected");
  assert.equal(approvalRequests, 1);
  assert.equal(writeExecutions, 0);

  // Execution tools are denied by default.
  const deniedExecute = await registry.execute(
    "test_execute",
    "{}"
  );

  assert.equal(deniedExecute.status, "rejected");
  assert.equal(executeExecutions, 0);

  // Verify an approved write can execute.
  const approvedRegistry = new ToolRegistry(
    new PermissionManager(async () => true)
  );

  approvedRegistry.register(
    defineTool({
      name: "test_approved_write",
      description: "Test approved write",
      access: "write",

      schema: z.strictObject({}),

      preview() {
        return "Preview approved test operation";
      },

      async execute() {
        writeExecutions++;
        return success("Approved write executed");
      },
    })
  );

  const approved = await approvedRegistry.execute(
    "test_approved_write",
    "{}"
  );

  assert.equal(approved.status, "success");
  assert.equal(writeExecutions, 1);

  // "always" is remembered per permission key; yolo skips prompts.
  let prompts = 0;
  const grantRegistry = new ToolRegistry(
    new PermissionManager(async () => {
      prompts++;
      return "always";
    })
  );

  grantRegistry.register(
    defineTool({
      name: "test_grant",
      description: "Test grant",
      access: "write",
      schema: z.strictObject({ key: z.string() }),
      permissionKey: ({ key }) => `grant:${key}`,
      preview: ({ key }) => `Do ${key}`,
      async execute() {
        return success("ok");
      },
    })
  );

  await grantRegistry.execute("test_grant", '{"key":"a"}');
  await grantRegistry.execute("test_grant", '{"key":"a"}');
  assert.equal(prompts, 1);

  await grantRegistry.execute("test_grant", '{"key":"b"}');
  assert.equal(prompts, 2);
  assert.deepEqual(grantRegistry.getGrants(), ["grant:a", "grant:b"]);

  grantRegistry.clearGrants();
  grantRegistry.setYolo(true);
  await grantRegistry.execute("test_grant", '{"key":"c"}');
  assert.equal(prompts, 2);

  console.log("\nAll permission tests passed!");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
