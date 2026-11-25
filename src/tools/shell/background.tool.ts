import { z } from "zod";

import { defineTool, failure, success } from "../types";
import { parseCommand } from "./run-command";
import {
  getJob,
  listJobs,
  readJob,
  startJob,
  stopJob,
  summarize,
} from "./background";

const MAX_READ_CHARS = 6_000;

export const bgStart = defineTool({
  name: "bg_start",

  description:
    "Start a long-running command (dev server, watcher, test watcher) " +
    "in the background and return its id immediately. No shell or pipes. " +
    "Always asks the user for approval. Read its output with bg_output " +
    "and stop it with bg_stop.",

  access: "write",

  schema: z.strictObject({
    command: z.string().min(1).max(500).describe(
      "Single command, e.g. npm run dev"
    ),
  }),

  permissionKey: ({ command }) => `bg_start: ${command.trim()}`,

  async prepare({ command }) {
    const argv = parseCommand(command);

    return {
      preview:
        `Start background process:\n\n  $ ${argv.join(" ")}\n\n` +
        `in ${process.cwd()}\nIt keeps running until stopped or Forge exits.`,
      async apply() {
        console.log(`[Forge] Starting in background: ${argv.join(" ")}`);
        const job = startJob(argv);

        return success(
          `Started ${summarize(job)}. Use bg_output with id ${job.id} to read output.`
        );
      },
    };
  },

  async execute() {
    return failure("bg_start requires preparation");
  },
});

export const bgOutput = defineTool({
  name: "bg_output",

  description:
    "Read output from a background process started with bg_start. " +
    "Returns only output produced since the last read unless all is true. " +
    "Without an id, lists all background processes.",

  access: "read",

  schema: z.strictObject({
    id: z.number().int().positive().optional().describe(
      "Process id from bg_start; omit to list all processes"
    ),
    all: z.boolean().optional().describe(
      "Return all buffered output instead of only new output"
    ),
  }),

  async execute({ id, all }) {
    if (id === undefined) {
      const jobs = listJobs();
      return success(jobs.length ? jobs.map(summarize).join("\n") : "No background processes.");
    }

    return success(readJob(getJob(id), all ?? false, MAX_READ_CHARS));
  },
});

export const bgStop = defineTool({
  name: "bg_stop",

  description: "Stop a background process started with bg_start.",

  access: "write",

  schema: z.strictObject({
    id: z.number().int().positive().describe("Process id from bg_start"),
  }),

  // Stopping a process Forge itself started is always safe.
  autoApprove: () => true,

  preview: ({ id }) => `Stop background process ${id}`,

  async execute({ id }) {
    const job = getJob(id);
    stopJob(job);

    return success(`Stopping ${summarize(job)}`);
  },
});
