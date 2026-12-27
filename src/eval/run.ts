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
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { GENERAL_TASKS, READ_TOOLS, snapshotWorkspace, judgeGeneral, agentMetrics, type GeneralTask } from "./general-agent";
import { loadGeneralValidationTasks } from "./general-validation";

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
  {
    name: "add-function",
    files: { "util.mjs": "export const double = (n) => n * 2;\n" },
    prompt:
      "Add and export isPalindrome(str) to util.mjs. It returns true if str reads the same backwards, ignoring case.",
    check: (d) => {
      writeFileSync(
        join(d, "t.mjs"),
        'import {isPalindrome as p} from "./util.mjs";if(!p("Level")||p("abc"))process.exit(1);'
      );
      return run(d, "node", ["t.mjs"]).status === 0
        ? null
        : "isPalindrome missing or wrong";
    },
  },
  {
    name: "bug-from-stack-trace",
    files: {
      "greet.mjs":
        "export function greet(user) {\n  return `Hi ${user.name}`;\n}\n",
      "main.mjs":
        'import { greet } from "./greet.mjs";\nconsole.log(greet(undefined));\n',
    },
    prompt:
      "Running main.mjs crashes:\nTypeError: Cannot read properties of undefined (reading 'name')\n    at greet (greet.mjs:2:27)\nFix greet so a missing user returns 'Hi guest' instead of crashing.",
    check: (d) => {
      const r = run(d, "node", ["main.mjs"]);
      return r.status === 0 && r.stdout.trim() === "Hi guest"
        ? null
        : `main.mjs output: ${r.stdout.trim() || r.stderr.slice(-120)}`;
    },
  },
  {
    name: "extract-constant",
    files: {
      "a.mjs": 'export const urlA = "https://api.example.com/v1" + "/a";\n',
      "b.mjs": 'export const urlB = "https://api.example.com/v1" + "/b";\n',
      "main.mjs":
        'import { urlA } from "./a.mjs";\nimport { urlB } from "./b.mjs";\nconsole.log(urlA, urlB);\n',
    },
    prompt:
      'The string "https://api.example.com/v1" is duplicated in a.mjs and b.mjs. Move it to an exported BASE_URL in a new constants.mjs and use it in both. Behavior must not change.',
    check: (d) => {
      if (!/BASE_URL/.test(read(d, "constants.mjs")))
        return "constants.mjs missing BASE_URL";
      if ((read(d, "a.mjs") + read(d, "b.mjs")).includes("api.example.com"))
        return "string still duplicated";
      const out = run(d, "node", ["main.mjs"]);
      return out.stdout.trim() ===
        "https://api.example.com/v1/a https://api.example.com/v1/b"
        ? null
        : `output changed: ${out.stdout.trim() || out.stderr.slice(0, 300)}`;
    },
  },
  {
    name: "edit-package-json",
    files: {
      "package.json":
        '{\n  "name": "demo",\n  "version": "1.0.0",\n  "scripts": { "start": "node index.js" }\n}\n',
    },
    prompt:
      'In package.json set the version to 2.0.0 and add a script "lint" with the value "eslint .". Keep the existing script.',
    check: (d) => {
      try {
        const p = JSON.parse(read(d, "package.json"));
        return p.version === "2.0.0" &&
          p.scripts?.lint === "eslint ." &&
          p.scripts?.start === "node index.js"
          ? null
          : "package.json content wrong";
      } catch {
        return "package.json is not valid JSON";
      }
    },
  },
  {
    name: "find-usages",
    files: {
      "api.mjs": "export function legacyApi() { return 1; }\n",
      "svc/orders.mjs":
        'import { legacyApi } from "../api.mjs";\nexport const o = () => legacyApi();\n',
      "svc/users.mjs": "export const u = () => 2;\n",
    },
    prompt:
      "Which file(s) call legacyApi besides where it is defined? Reply with the path only.",
    check: (_d, answer) =>
      answer.includes("orders") && !answer.includes("users")
        ? null
        : `answer was: ${answer}`,
  },
  {
    name: "delete-unused-file",
    files: {
      "used.mjs": "export const x = 1;\n",
      "unused.mjs": "export const y = 2;\n",
      "main.mjs": 'import { x } from "./used.mjs";\nconsole.log(x);\n',
    },
    prompt: "unused.mjs is not imported anywhere. Delete it and nothing else.",
    check: (d) =>
      read(d, "unused.mjs") === "" && run(d, "node", ["main.mjs"]).status === 0
        ? null
        : "unused.mjs still present or main.mjs broken",
  },
  {
    name: "add-interface-field",
    files: {
      "tsconfig.json":
        '{"compilerOptions":{"strict":true,"noEmit":true,"target":"es2022","module":"esnext","moduleResolution":"bundler"},"include":["*.ts"]}',
      "user.ts": "export interface User {\n  id: number;\n  name: string;\n}\n",
      "make.ts":
        'import type { User } from "./user";\nexport const make = (): User => ({ id: 1, name: "a" });\n',
    },
    prompt:
      "Add a required `email: string` field to the User interface and update make.ts so the project still type-checks (use a@example.com).",
    check: (d) =>
      !/email/.test(read(d, "user.ts"))
        ? "email not added"
        : run(d, join(here, "../../node_modules/.bin/tsc"), ["-p", "."])
              .status === 0
          ? null
          : "tsc fails",
  },
  {
    name: "fix-failing-test",
    files: {
      "price.mjs":
        "export function total(items) {\n  return items.reduce((s, i) => s + i.price, 0) * 1.1;\n}\n",
      "price.test.mjs":
        'import assert from "node:assert/strict";\nimport { total } from "./price.mjs";\nassert.equal(total([{ price: 10 }, { price: 5 }]), 15);\n',
    },
    prompt:
      "Run `node price.test.mjs`; it fails. total() must be a plain sum with no tax. Fix price.mjs, not the test.",
    check: (d) =>
      run(d, "node", ["price.test.mjs"]).status === 0 &&
      read(d, "price.test.mjs").includes("15")
        ? null
        : "test still failing or test was edited",
  },
  {
    name: "verify-tests",
    files: {
      "package.json": '{"name":"t","scripts":{"test":"node calc.test.mjs"}}',
      "calc.mjs":
        'export function add(a, b) {\n  if (typeof a !== "number" || typeof b !== "number") throw new TypeError("numbers only");\n  return a + b;\n}\n',
      "calc.test.mjs":
        'import assert from "node:assert/strict";\nimport { add } from "./calc.mjs";\nassert.equal(add(1, 2), 3);\nassert.throws(() => add("a", 1), TypeError);\n',
    },
    prompt:
      "Make add() in calc.mjs also accept numeric strings, so add('2', 3) returns 5. Existing behavior must keep working.",
    check: (d) => {
      writeFileSync(
        join(d, "t.mjs"),
        'import { add } from "./calc.mjs";if (add("2", 3) !== 5) process.exit(1);'
      );
      return run(d, "node", ["t.mjs"]).status === 0 &&
        run(d, "node", ["calc.test.mjs"]).status === 0
        ? null
        : "add('2',3) wrong or existing tests broken";
    },
  },
];

const args = process.argv.slice(2);
const filter = args.includes("--filter")
  ? args[args.indexOf("--filter") + 1]
  : "";
const asJson = args.includes("--json");
const showAnswers = args.includes("--show-answers");
const suite = args.includes("--suite") ? args[args.indexOf("--suite")+1] : "code";
if (suite !== "code" && suite !== "general" && suite !== "general-validation") throw Error("Choose --suite code, general or general-validation.");
const general = suite !== "code";
const generalTasks = suite === "general-validation"
  ? loadGeneralValidationTasks(join(here,"../.."), process.env.FORGE_CITATION_VERIFY === "1") : GENERAL_TASKS;
const selected: (EvalTask | GeneralTask)[] = [...(general ? generalTasks : TASKS)].filter(t=>t.name.includes(filter));
if (!selected.length) throw Error("No matching evaluation tasks.");
if (args.includes("--list")) {
  console.log(selected.map(t=>t.name).join("\n"));
  process.exit(0);
}
const timeoutMs = args.includes("--timeout-ms") ? Number(args[args.indexOf("--timeout-ms")+1]) : general ? 600_000 : 300_000;
if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1) throw Error("--timeout-ms must be a positive integer.");
const runsArg = Number.parseInt(
  args.includes("--runs") ? args[args.indexOf("--runs") + 1] : "1",
  10
);
// Repeating each task shows the pass rate; a single run swings by a few tasks.
const runs = Number.isFinite(runsArg) && runsArg > 0 ? runsArg : 1;
const outFile = args.includes("--out") ? args[args.indexOf("--out") + 1] : "";
const bin = join(here, "../../bin/forge.mjs");
const forgeHome = mkdtempSync(join(tmpdir(), "forge-eval-home-"));

const results: {
  name: string;
  passed: boolean;
  reason: string | null;
  seconds: number;
  tools: number;
  metrics?: ReturnType<typeof agentMetrics>;
  fixtureDigest?: string;
  answer?: string;
  discovery?: unknown;
}[] = [];

for (const task of selected.flatMap(
  (t) => Array.from({ length: runs }, () => t)
)) {
  const dir = mkdtempSync(join(tmpdir(), `forge-eval-${task.name}-`));

  for (const [file, content] of Object.entries(task.files)) {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    writeFileSync(join(dir, file), content);
  }

  if (task.files["tsconfig.json"]) {
    symlinkSync(join(here, "../../node_modules"), join(dir, "node_modules"));
  }

  // Fixtures are trusted so project-level features (test verification) apply.
  if (!general && process.env.FORGE_EVAL_TRUST !== "0") writeFileSync(
    join(forgeHome, "trust.json"),
    JSON.stringify({
      projects: { [realpathSync(dir)]: { trusted: true, grants: [] } },
    })
  );

  const generalTask = general ? generalTasks.find(t=>t.name===task.name) : undefined;
  const snapshot = generalTask ? snapshotWorkspace(dir) : undefined;
  if (generalTask) console.error("[Forge eval] Running",task.name);
  const start = Date.now();
  const proc = spawnSync(
    process.execPath,
    [bin, "-p", task.prompt.trim(), "--output-format", "json", ...(generalTask ?
      ["--profile","general","--allowed-tools",(generalTask.allowedTools??READ_TOOLS).join(","),"--max-turns","4","--trace-context"] : ["--yes"])],
    {
      cwd: dir,
      encoding: "utf8",
      timeout: timeoutMs,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, FORGE_HOME: forgeHome },
    }
  );

  let answer = "";
  let discovery: unknown;
  let tools = 0;
  let reason: string | null = null;
  let metrics: ReturnType<typeof agentMetrics> | undefined;

  try {
    const line = proc.stdout.trim().split("\n").pop() ?? "";
    const out = JSON.parse(line);
    answer = String(out.result ?? "");
    tools = out.tools?.length ?? 0;

    if (generalTask) {
      metrics = agentMetrics(out);
      if (showAnswers && Array.isArray(out.context_trace)) discovery = out.context_trace.find((t: {discovery?:unknown}) => t.discovery)?.discovery;
      reason = proc.error || proc.status!==0 ? "Forge subprocess failed or timed out" :
        judgeGeneral(generalTask,out,snapshot===snapshotWorkspace(dir));
    } else if (out.is_error) reason = `forge error: ${answer}`;
  } catch {
    reason = `no result (exit ${proc.status}): ${proc.stderr.slice(-200)}`;
  }

  if (!generalTask) reason ??= (task as EvalTask).check(dir, answer);
  results.push({
    name: task.name,
    passed: reason === null,
    reason,
    seconds: Math.round((Date.now() - start) / 100) / 10,
    tools,
    ...(metrics?{metrics}:{}),
    ...(suite === "general-validation" ? {fixtureDigest: snapshot} : {}),
    ...(generalTask && showAnswers ? {answer, ...(discovery ? {discovery} : {})} : {}),
  });
  rmSync(dir, { recursive: true, force: true });
}

rmSync(forgeHome, { recursive: true, force: true });

const passed = results.filter((r) => r.passed).length;

// Per-task pass counts across repeated runs.
const rates = new Map<string, { passed: number; runs: number; reason: string | null }>();

for (const r of results) {
  const rate = rates.get(r.name) ?? { passed: 0, runs: 0, reason: null };

  rate.runs++;
  rate.passed += r.passed ? 1 : 0;
  rate.reason ??= r.reason;
  rates.set(r.name, rate);
}

if (outFile) {
  writeFileSync(
    outFile,
    JSON.stringify(
      { ...(general?{suite}:{}), model: process.env.LLM_MODEL ?? "forge-fast", date: new Date().toISOString(), passed, total: results.length, results },
      null,
      2
    ) + "\n"
  );
}

if (asJson) {
  console.log(JSON.stringify({ ...(general?{suite}:{}), passed, total: results.length, results }));
} else if (runs > 1) {
  for (const [name, rate] of rates) {
    console.log(
      `${rate.passed === rate.runs ? "PASS" : rate.passed ? "FLAKY" : "FAIL"} ` +
        `${name} ${rate.passed}/${rate.runs}` +
        (rate.passed < rate.runs && rate.reason ? `\n     ${rate.reason.split("\n")[0].slice(0, 160)}` : "")
    );
  }

  console.log(
    `\n${passed}/${results.length} runs passed (${Math.round((passed / results.length) * 100)}%)`
  );
} else {
  for (const r of results) {
    console.log(
      `${r.passed ? "PASS" : "FAIL"} ${r.name} (${r.seconds}s, ${r.tools} tools)` +
        (r.reason ? `\n     ${r.reason}` : "")
    );
  }

  console.log(`\n${passed}/${results.length} passed`);
  if(general) console.table(results.map(r=>({task:r.name,passed:r.passed,seconds:r.seconds,tools:r.tools,modelCalls:r.metrics?.modelCalls??null,
    promptTokens:r.metrics?.promptTokens??null,completionTokens:r.metrics?.completionTokens??null,route:r.metrics?.routes.join(",")??"-"})));
}

process.exit(passed === results.length ? 0 : 1);

