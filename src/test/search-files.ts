import { searchFilesTool } from "../tools/filesystem/search-files";

async function main() {
  const result = await searchFilesTool(
    "new OpenAI",
    "src"
  );

  console.log(result);
}

main().catch(console.error);
