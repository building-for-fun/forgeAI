import { spawn, type ChildProcess } from "node:child_process";
import { safeEnv } from "../../security/paths";
import { sandboxed } from "../../security/sandbox";

const MAX_BUFFER_CHARS = 100_000;
const MAX_JOBS = 8;

export type Job = {
  id: number;
  command: string;
  pid: number | undefined;
  startedAt: number;
  status: "running" | "exited" | "stopped";
  exitCode: number | null;
  output: string;
  // Characters dropped from the front of `output` so far.
  dropped: number;
  cursor: number;
  child: ChildProcess;
};

const jobs = new Map<number, Job>();
let nextId = 1;

function append(job: Job, chunk: string): void {
  job.output += chunk;

  if (job.output.length > MAX_BUFFER_CHARS) {
    const cut = job.output.length - MAX_BUFFER_CHARS;
    job.output = job.output.slice(cut);
    job.dropped += cut;
  }
}

export function startJob(argv: readonly string[]): Job {
  const running = [...jobs.values()].filter((j) => j.status === "running");

  if (running.length >= MAX_JOBS) {
    throw new Error(`Too many background processes (max ${MAX_JOBS}); stop one first`);
  }

  const [program, ...args] = sandboxed(argv);

  // A new process group lets us stop the whole tree (npm -> node).
  const child = spawn(program, args, {
    cwd: process.cwd(),
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
    env: safeEnv({ NO_COLOR: "1" }),
  });

  const job: Job = {
    id: nextId++,
    command: argv.join(" "),
    pid: child.pid,
    startedAt: Date.now(),
    status: "running",
    exitCode: null,
    output: "",
    dropped: 0,
    cursor: 0,
    child,
  };

  child.stdout?.setEncoding("utf8").on("data", (d: string) => append(job, d));
  child.stderr?.setEncoding("utf8").on("data", (d: string) => append(job, d));
  child.on("error", (error) => {
    append(job, `[spawn error] ${error.message}\n`);
    if (job.status === "running") job.status = "exited";
  });
  child.on("exit", (code) => {
    job.exitCode = code;
    if (job.status === "running") job.status = "exited";
  });

  jobs.set(job.id, job);
  return job;
}

export function getJob(id: number): Job {
  const job = jobs.get(id);

  if (!job) throw new Error(`No background process with id ${id}`);

  return job;
}

export function listJobs(): Job[] {
  return [...jobs.values()];
}

function describe(job: Job): string {
  const state =
    job.status === "running"
      ? "running"
      : job.status === "stopped"
        ? "stopped"
        : `exited (code ${job.exitCode})`;

  return `[${job.id}] ${state}: ${job.command}`;
}

export function summarize(job: Job): string {
  return describe(job);
}

/** Output produced since the last read (or everything still buffered). */
export function readJob(job: Job, all: boolean, maxChars: number): string {
  const total = job.dropped + job.output.length;
  const from = all ? job.dropped : Math.max(job.cursor, job.dropped);
  let text = job.output.slice(from - job.dropped);

  job.cursor = total;

  if (text.length > maxChars) {
    text = "[earlier output truncated]\n" + text.slice(-maxChars);
  }

  return `${describe(job)}\n${text.trim() || "(no new output)"}`;
}

export function stopJob(job: Job): void {
  if (job.status !== "running" || !job.pid) return;

  job.status = "stopped";

  try {
    process.kill(-job.pid, "SIGTERM");
  } catch {
    job.child.kill("SIGTERM");
  }

  // Escalate if it ignores SIGTERM.
  setTimeout(() => {
    if (job.child.exitCode === null && job.child.signalCode === null) {
      try {
        process.kill(-job.pid!, "SIGKILL");
      } catch {
        job.child.kill("SIGKILL");
      }
    }
  }, 3_000).unref();
}

export function stopAllJobs(): void {
  for (const job of jobs.values()) {
    if (job.status === "running" && job.pid) {
      try {
        process.kill(-job.pid, "SIGKILL");
      } catch {
        job.child.kill("SIGKILL");
      }
    }
  }
}

// Never leave dev servers running after Forge exits.
process.once("exit", stopAllJobs);
