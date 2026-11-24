import assert from "node:assert/strict";
import { mkdtemp, writeFile, access } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { htmlToText, isPrivateAddress, parseWebUrl, webFetchTool } from "../tools/web/web-fetch";
import { deleteFileTool } from "../tools/filesystem/delete-file";

async function main() {
  assert.equal(isPrivateAddress("127.0.0.1"), true);
  assert.equal(isPrivateAddress("10.1.2.3"), true);
  assert.equal(isPrivateAddress("192.168.0.9"), true);
  assert.equal(isPrivateAddress("169.254.169.254"), true);
  assert.equal(isPrivateAddress("::1"), true);
  assert.equal(isPrivateAddress("::ffff:127.0.0.1"), true);
  assert.equal(isPrivateAddress("8.8.8.8"), false);

  assert.throws(() => parseWebUrl("file:///etc/passwd"));
  assert.throws(() => parseWebUrl("https://u:p@example.com"));

  await assert.rejects(webFetchTool("http://localhost:11434"));
  await assert.rejects(webFetchTool("http://169.254.169.254/latest"));

  assert.equal(htmlToText("<p>Hi <b>there</b></p><script>x()</script>"), "Hi there");

  const dir = await mkdtemp(join(tmpdir(), "forge-del-"));
  const cwd = process.cwd();
  process.chdir(dir);
  try {
    await writeFile("a.txt", "x");
    await writeFile(".env", "secret");
    await assert.rejects(deleteFileTool(".env"));
    await assert.rejects(deleteFileTool("../a.txt"));
    await assert.rejects(deleteFileTool("/etc/hosts"));
    await deleteFileTool("a.txt");
    await assert.rejects(access("a.txt"));
  } finally {
    process.chdir(cwd);
  }

  console.log("All web/delete tool tests passed!");
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
