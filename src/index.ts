import { runAgent } from "./agent";

async function main() {
  console.log("Forge is starting...\n");

  const response = await runAgent(
    "Check the Git repository status, then search for where " +
    "the ToolRegistry class is implemented. Read that file " +
    "and explain how tools are registered and executed. " +
    "Do not modify any files."
  );

  console.log("\nForge:\n");
  console.log(response);
}

main().catch((error) => {
  console.error("Forge failed:", error);
  process.exit(1);
});