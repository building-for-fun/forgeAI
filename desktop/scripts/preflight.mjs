import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const desktop = fileURLToPath(new URL("../", import.meta.url));
const root = resolve(desktop, "..");

export function checkPrerequisites({
  platform = process.platform,
  nodeVersion = process.versions.node,
  command = (name, args) => {
    const result = spawnSync(name, args, { encoding: "utf8", timeout: 10000, windowsHide: true });
    return result.status === 0 && !result.error;
  },
  exists = existsSync,
} = {}) {
  const issues = [];
  if (Number(nodeVersion.split(".")[0]) < 22) issues.push("Use Node.js 22 or newer.");
  if (!exists(resolve(root, "bin/forge.mjs")) || !exists(resolve(root, "node_modules/tsx"))) {
    issues.push("Install Forge dependencies from the repository root: npm ci");
  }
  if (!exists(resolve(desktop, "node_modules/@tauri-apps/cli"))) {
    issues.push("Install desktop dependencies from desktop/: npm install");
  }
  const rustHelp = platform === "win32"
    ? "Install stable Rust using https://rustup.rs/ (MSVC toolchain), then reopen the terminal."
    : "Install stable Rust using https://rustup.rs/ and ensure Cargo is on PATH. If already installed, try source ~/.cargo/env.";
  if (!command("cargo", ["--version"]) || !command("rustc", ["--version"])) {
    issues.push(rustHelp);
  }
  if (platform === "darwin" && !command("xcode-select", ["-p"])) {
    issues.push("Install Xcode Command Line Tools: xcode-select --install");
  }
  return issues;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const issues = checkPrerequisites();
  if (issues.length) {
    console.error("Forge Desktop cannot start from source yet:");
    for (const issue of issues) console.error("  - " + issue);
    console.error("These are development-only requirements. See https://v2.tauri.app/start/prerequisites/ for OS-specific build dependencies.");
    process.exitCode = 1;
  } else {
    console.log("Forge Desktop development prerequisites detected.");
  }
}
