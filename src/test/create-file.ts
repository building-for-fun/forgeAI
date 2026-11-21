import { createFileTool } from "../tools/create-file";

async function main() {
  const result = await createFileTool(
    "forge-example.ts",
    'export const greeting = "Hello from Forge";\n'
  );

  console.log(result);
}

main().catch(console.error);