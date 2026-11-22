import { gitDiffTool } from "../tools/git/git-diff";

async function main() {
  console.log("Unstaged changes:");
  console.log(await gitDiffTool("unstaged"));

  console.log("\nStaged changes:");
  console.log(await gitDiffTool("staged"));
}

main().catch(console.error);