
import { readFileTool } from "../tools/read-file";

async function main() {
  const content = await readFileTool("package.json");

  console.log("File contents:\n");
  console.log(content);
}

main().catch(console.error);
