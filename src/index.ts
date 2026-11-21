
import { runAgent } from "./agent";

async function main() {
  console.log("Forge is starting...\n");

const response = await runAgent(
  "Check the Git repository status and inspect any " +
  "unstaged changes. Summarize which files changed " +
  "and what those changes do. Do not modify anything."
);

  console.log("\nForge:\n");
  console.log(response);
}

main().catch((error) => {
  console.error("Forge failed:", error);
  process.exit(1);
});
