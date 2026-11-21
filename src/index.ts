import { runAgent } from "./agent";

async function main() {
  console.log("Forge is starting...\n");

  const response = await runAgent(
    "Read package.json and tell me the project name and version."
  );

  console.log("\nForge:\n");
  console.log(response);
}

main().catch((error) => {
  console.error("Forge failed:", error);
  process.exit(1);
});
