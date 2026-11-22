import { listFilesTool } from "../tools/filesystem/list-files";

async function main() {
  const result = await listFilesTool("src");

  console.log(JSON.stringify(JSON.parse(result), null, 2));
}

main().catch(console.error);
