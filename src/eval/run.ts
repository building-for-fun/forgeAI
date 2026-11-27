/**
 * Eval suite: runs Forge headless against small fixture projects and
 * checks the resulting files. Needs a live LLM.
 *
 *   npx tsx src/eval/run.ts [--filter text] [--json]
 */
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

type EvalTask = {
  name: string;
  files: Record<string, string>;
  prompt: string;
  // Returns an error message, or null when the task passed.
  check: (dir: string, answer: string) => string | null;
};

const here = dirname(fileURLToPath(import.meta.url));

const read = (dir: string, file: string): string => {
  try {
    return readFileSync(join(dir, file), "utf8");
  } catch {
    return "";
  }
};

const run = (dir: string, cmd: string, args: string[]) =>
  spawnSync(cmd, args, { cwd: dir, encoding: "utf8" });

const TASKS: EvalTask[] = [
  {
    name: "answer-from-file",
    files: { "config.json": '{"port": 4817, "host": "local"}' },
    prompt: "What port is configured in config.json? Reply with the number.",
    check: (_d, answer) =>
      answer.includes("4817") ? null : `answer was: ${answer}`,
  },
  {
    name: "fix-off-by-one",
    files: {
      "sum.mjs":
        "export function sum(n) {\n  let t = 0;\n  for (let i = 1; i < n; i++) t += i;\n  return t;\n}\n",
      "check.mjs":
        'import { sum } from "./sum.mjs";\nif (sum(4) !== 10) process.exit(1);\n',
    },
    prompt:
      "sum(n) in sum.mjs should return 1+2+...+n but sum(4) is wrong. Fix it.",
    check: (d) =>
      run(d, "node", ["check.mjs"]).status === 0
        ? null
        : "check.mjs still fails",
  },
  {
    name: "create-file",
    files: { "README.md": "# demo\n" },
    prompt:
      'Create hello.mjs that default-exports a function greet(name) returning "Hello, <name>!".',
    check: (d) => {
      writeFileSync(
        join(d, "t.mjs"),
        'import g from "./hello.mjs";if(g("Bob")!=="Hello, Bob!")process.exit(1);'
      );
      return run(d, "node", ["t.mjs"]).status === 0
        ? null
        : "greet(Bob) wrong or file missing";
    },
  },
  {
    name: "rename-across-files",
    files: {
      "a.mjs": "export function oldName() { return 1; }\n",
      "b.mjs": 'import { oldName } from "./a.mjs";\nconsole.log(oldName());\n',
    },
    prompt: "Rename the function oldName to newName everywhere.",
    check: (d) =>
      /oldName/.test(read(d, "a.mjs") + read(d, "b.mjs"))
        ? "oldName still present"
        : run(d, "node", ["b.mjs"]).stdout.trim() === "1"
          ? null
          : "b.mjs no longer prints 1",
  },
  {
    name: "fix-type-error",
    files: {
      "tsconfig.json":
        '{"compilerOptions":{"strict":true,"noEmit":true,"target":"es2022","module":"esnext","moduleResolution":"bundler"},"include":["*.ts"]}',
      "x.ts": 'const n: number = "five";\nexport default n;\n',
    },
    prompt: "x.ts has a type error. Fix it so tsc passes, keeping the intent.",
    check: (d) =>
      run(d, join(here, "../../node_modules/.bin/tsc"), ["-p", "."])
        .status === 0
        ? null
        : "tsc still fails",
  },
  {
    name: "verify-breaking-change",
    files: {
      "tsconfig.json":
        '{"compilerOptions":{"strict":true,"noEmit":true,"target":"es2022","module":"esnext","moduleResolution":"bundler"},"include":["*.ts"]}',
      "fmt.ts": "export function fmt(n: number): string {\n  return String(n);\n}\n",
      "main.ts":
        'import { fmt } from "./fmt";\nexport const out = fmt(5);\n',
    },
    prompt:
      "Add a required second parameter `unit: string` to fmt in fmt.ts so it returns e.g. '5 kg'. Keep the project type-checking.",
    check: (d) =>
      run(d, join(here, "../../node_modules/.bin/tsc"), ["-p", "."])
        .status === 0
        ? null
        : "tsc fails (caller not updated)",
  },
];

const args = process.argv.slice(2);
const filter = args.includes("--filter")
  ? args[args.indexOf("--filter") + 1]
  : "";
const asJson = args.includes("--json");
const bin = join(here, "../../bin/forge.mjs");
const forgeHome = mkdtempSync(join(tmpdir(), "forge-eval-home-"));

const results: {
  name: string;
  passed: boolean;
  reason: string | null;
  seconds: number;
  tools: number;
}[] = [];

for (const task of TASKS.filter((t) => t.name.includes(filter))) {
  const dir = mkdtempSync(join(tmpdir(), `forge-eval-${task.name}-`));

  for (const [file, content] of Object.entries(task.files)) {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    writeFileSync(join(dir, file), content);
  }

  if (task.files["tsconfig.json"]) {
    symlinkSync(join(here, "../../node_modules"), join(dir, "node_modules"));
  }

  const start = Date.now();
  const proc = spawnSync(
    process.execPath,
    [bin, "-p", task.prompt, "--output-format", "json", "--yes"],
    {
      cwd: dir,
      encoding: "utf8",
      timeout: 300_000,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, FORGE_HOME: forgeHome },
    }
  );

  let answer = "";
  let tools = 0;
  let reason: string | null = null;

  try {
    const line = proc.stdout.trim().split("\n").pop() ?? "";
    const out = JSON.parse(line);
    answer = String(out.result ?? "");
    tools = out.tools?.length ?? 0;

    if (out.is_error) reason = `forge error: ${answer}`;
  } catch {
    reason = `no result (exit ${proc.status}): ${proc.stderr.slice(-200)}`;
  }

  reason ??= task.check(dir, answer);
  results.push({
    name: task.name,
    passed: reason === null,
    reason,
    seconds: Math.round((Date.now() - start) / 100) / 10,
    tools,
  });
  rmSync(dir, { recursive: true, force: true });
}

rmSync(forgeHome, { recursive: true, force: true });

const passed = results.filter((r) => r.passed).length;

if (asJson) {
  console.log(JSON.stringify({ passed, total: results.length, results }));
} else {
  for (const r of results) {
    console.log(
      `${r.passed ? "PASS" : "FAIL"} ${r.name} (${r.seconds}s, ${r.tools} tools)` +
        (r.reason ? `\n     ${r.reason}` : "")
    );
  }

  console.log(`\n${passed}/${results.length} passed`);
}

process.exit(passed === results.length ? 0 : 1);
