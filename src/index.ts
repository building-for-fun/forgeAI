import { terminal } from "./cli/terminal";
import {
  HEADLESS_USAGE,
  parseArgs,
  runHeadless,
  UsageError,
} from "./headless";

async function main(): Promise<number> {
  const args = process.argv.slice(2);

  if (args.length === 0 && process.stdin.isTTY) {
    console.log(
      HEADLESS_USAGE +
        "\nStart the interactive TUI with `forge` (or `npm start`)."
    );
    return 0;
  }

  let options;

  try {
    options = parseArgs(args);
  } catch (error) {
    if (error instanceof UsageError) {
      console.error(`${error.message}\n\n${HEADLESS_USAGE}`);
      return 2;
    }

    throw error;
  }

  if (options.help) {
    console.log(HEADLESS_USAGE);
    return 0;
  }

  return runHeadless(options);
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error) => {
    console.error("[Forge] Fatal error:", error);
    process.exitCode = 1;
  })
  .finally(() => {
    terminal.close();
  });
