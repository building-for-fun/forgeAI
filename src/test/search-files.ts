import { searchFilesTool } from "../tools/search-files";

async function main() {
  const result = await searchFilesTool(
    "new OpenAI",
    "src"
  );

  console.log(result);
}

main().catch(console.error);
