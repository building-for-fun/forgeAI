
import { runAgent } from "./agent";

async function main() {
  console.log("Forge is starting...\n");

const response = await runAgent(
  "Check the Git status, then create src/greet.ts " +
  "exporting a function greet(name: string) " +
  "that returns a greeting. " +
  "Do not modify any existing files."
);

  console.log("\nForge:\n");
  console.log(response);
}

main().catch((error) => {
  console.error("Forge failed:", error);
  process.exit(1);
});
