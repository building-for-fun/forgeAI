/** Runs every offline test script in src/test (skips live-LLM ones). */
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const LIVE = new Set([
  "agent-session.ts",
  "test-ollama.ts",
  "test-stream.ts",
  "benchmark.ts",
]);
const dir = dirname(fileURLToPath(import.meta.url));
const only = process.argv[2];
const files = readdirSync(dir)
  .filter((f) => f.endsWith(".ts") && f !== "run-all.ts" && !LIVE.has(f))
  .filter((f) => !only || f.includes(only))
  .sort();
const failed: string[] = [];

for (const file of files) {
  const r = spawnSync(
    process.execPath,
    ["--import", "tsx", join(dir, file)],
    { encoding: "utf8", env: { ...process.env, FORGE_HOME: join(dir, ".nohome"), FORGE_AUDIT: "0" } }
  );
  const ok = r.status === 0;
  console.log(`${ok ? "PASS" : "FAIL"} ${file}`);

  if (!ok) {
    failed.push(file);
    console.log((r.stdout + r.stderr).split("\n").slice(-15).join("\n"));
  }
}

console.log(`\n${files.length - failed.length}/${files.length} passed`);
process.exit(failed.length ? 1 : 0);
