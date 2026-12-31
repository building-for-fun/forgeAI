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
const TEST_TIMEOUT_MS = 90_000;
const dir = dirname(fileURLToPath(import.meta.url));
const only = process.argv[2];
const files = readdirSync(dir)
  .filter((f) => f.endsWith(".ts") && f !== "run-all.ts" && !LIVE.has(f))
  .filter((f) => !only || f.includes(only))
  .sort();
const failed: string[] = [];

for (const file of files) {
  // Emit before spawning so CI logs identify a test even if it never exits.
  console.log(`RUN  ${file}`);
  const r = spawnSync(
    process.execPath,
    ["--import", "tsx", join(dir, file)],
    {
      encoding: "utf8",
      timeout: TEST_TIMEOUT_MS,
      maxBuffer: 10 * 1024 * 1024,
      env: {
        ...process.env,
        FORGE_HOME: join(dir, ".nohome"),
        FORGE_AUDIT: "0",
      },
    },
  );
  // Node adds errno fields (including code) to spawn errors.
  const spawnError = r.error as NodeJS.ErrnoException | undefined;
  const timedOut = spawnError?.code === "ETIMEDOUT";
  const ok = r.status === 0 && !r.error;
  console.log(`${ok ? "PASS" : "FAIL"} ${file}`);

  if (!ok) {
    failed.push(file);
    if (timedOut) {
      console.error(`Timed out after ${TEST_TIMEOUT_MS / 1000}s: ${file}`);
    } else if (r.error) {
      console.error(`Could not run ${file}: ${r.error.message}`);
    } else if (r.signal) {
      console.error(`${file} terminated by signal ${r.signal}`);
    } else {
      console.error(`${file} exited with status ${r.status}`);
    }

    const output = [r.stdout, r.stderr].filter(Boolean).join("\n");
    if (output) console.log(output.split("\n").slice(-30).join("\n"));
  }
}

console.log(`\n${files.length - failed.length}/${files.length} passed`);
process.exit(failed.length ? 1 : 0);
