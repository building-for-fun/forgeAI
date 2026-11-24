import { spawn } from "node:child_process";

const NATIVE_COMMANDS: Record<string, [string, string[]][]> = {
  darwin: [["pbcopy", []]],
  win32: [["clip", []]],
  linux: [
    ["wl-copy", []],
    ["xclip", ["-selection", "clipboard"]],
    ["xsel", ["--clipboard", "--input"]],
  ],
};

function pipeTo(
  command: string,
  args: string[],
  text: string
): Promise<boolean> {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      stdio: ["pipe", "ignore", "ignore"],
    });

    child.on("error", () => resolve(false));
    child.on("close", (code) => resolve(code === 0));
    child.stdin.on("error", () => resolve(false));
    child.stdin.end(text);
  });
}

/** Copy via the platform clipboard tool; false if none is available. */
export async function copyNative(text: string): Promise<boolean> {
  for (const [command, args] of NATIVE_COMMANDS[process.platform] ?? []) {
    if (await pipeTo(command, args, text)) {
      return true;
    }
  }

  return false;
}

/** Extract the contents of the last fenced code block, if any. */
export function lastCodeBlock(markdown: string): string | null {
  const blocks = [...markdown.matchAll(/```[^\n]*\n([\s\S]*?)```/g)];

  return blocks.length > 0
    ? blocks[blocks.length - 1][1].replace(/\n$/, "")
    : null;
}
