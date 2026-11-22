import { gitStatusTool } from "../tools/git/git-status";

async function main() {
  const result = await gitStatusTool();

  console.log(JSON.stringify(JSON.parse(result), null, 2));
}

main().catch(console.error);