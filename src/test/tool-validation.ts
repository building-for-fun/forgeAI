
import assert from "node:assert/strict";
import { toolRegistry } from "../tools";

async function main() {
  const names = toolRegistry.getNames();

  assert.equal(names.length, 31);
  assert.ok(names.includes("run_writers"));
  assert.ok(names.includes("repo_map"));
  assert.ok(names.includes("glob_files"));
  assert.ok(names.includes("multi_edit_file"));
  assert.ok(names.includes("run_command"));
  assert.ok(names.includes("edit_file"));
  // Valid read-only tool execution
  const valid = await toolRegistry.execute(
    "git_status",
    "{}"
  );
  assert.equal(valid.status, "success");

  // Missing required argument
  const missing = await toolRegistry.execute(
    "read_file",
    "{}"
  );
  assert.equal(missing.status, "error");

  // Incorrect type
  const wrongType = await toolRegistry.execute(
    "read_file",
    '{"path":123}'
  );
  assert.equal(wrongType.status, "error");

  // Invalid enum
  const wrongEnum = await toolRegistry.execute(
    "git_diff",
    '{"mode":"everything"}'
  );
  assert.equal(wrongEnum.status, "error");

  // Unknown properties rejected
  const extra = await toolRegistry.execute(
    "git_status",
    '{"force":true}'
  );
  assert.equal(extra.status, "error");

  // Unknown tool
  const unknown = await toolRegistry.execute(
    "delete_everything",
    "{}"
  );
  assert.equal(unknown.status, "error");

  // Invalid JSON
  const invalidJSON = await toolRegistry.execute(
    "read_file",
    "{invalid}"
  );
  assert.equal(invalidJSON.status, "error");

  // Empty objects cannot be used as read_file args
  const empty = await toolRegistry.execute(
    "read_file",
    '{"path":""}'
  );
  assert.equal(empty.status, "error");

  // Verify schema exposure to the model
  const definitions = toolRegistry.getDefinitions();
  const readDefinition = definitions.find(
    (tool) =>
      tool.type === "function" &&
      tool.function.name === "read_file"
  );

  assert.ok(readDefinition);

  console.log("\nAll Zod tool validation tests passed!");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
