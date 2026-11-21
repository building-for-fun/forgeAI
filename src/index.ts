
import { runAgent } from "./agent";

async function main() {
  console.log("Forge is starting...\n");

  const response = await runAgent(
    "Check the current Git repository status. " +
    "Tell me which branch I'm on, whether there are " +
    "uncommitted changes, and which files are affected. " +
    "Do not modify anything."
  );

  console.log("\nForge:\n");
  console.log(response);
}

main().catch((error) => {
  console.error("Forge failed:", error);
  process.exit(1);
});
