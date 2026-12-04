import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { suggestContext } from "./hardware";

const TEMPLATE = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "ollama",
  "Modelfile.fast"
);

const VISION_FILE = join(dirname(TEMPLATE), "Modelfile");

export const DEFAULT_TAG = "forge-fast";
export const VISION_TAG = "forge-vision";
export const VISION_BASE = "qwen2.5vl:7b";

/** Name of the tuned model built for a base model, e.g. forge-llama3.2-3b. */
export function tunedTag(base: string): string {
  const clean = base
    .replace(/:latest$/, "")
    .toLowerCase()
    .replace(/[^a-z0-9.]+/g, "-")
    .replace(/^-+|-+$/g, "");

  return clean === "qwen3-4b-instruct" ? DEFAULT_TAG : `forge-${clean}`;
}

/** The Forge Modelfile template with its FROM line pointed at `base`. */
export function renderModelfile(
  template: string,
  base: string,
  numCtx?: number
): string {
  if (!/^FROM\s+\S+/m.test(template)) {
    throw new Error("Modelfile template has no FROM line");
  }

  const rendered = template.replace(/^FROM\s+\S+/m, `FROM ${base}`);

  return numCtx
    ? rendered.replace(/^PARAMETER num_ctx\s+\d+/m, `PARAMETER num_ctx ${numCtx}`)
    : rendered;
}

/** Context size for tuned builds: explicit arg, then FORGE_NUM_CTX, else the template's. */
export function parseNumCtx(value: string | undefined): number | undefined {
  const n = Number.parseInt((value ?? "").replace(/k$/i, "000"), 10);

  return Number.isFinite(n) && n >= 1024
    ? /k$/i.test(value ?? "") ? Math.round(n / 1000) * 1024 : n
    : undefined;
}

/** Builds forge-vision from ollama/Modelfile (qwen2.5vl:7b). */
export function buildVisionModel(onLine?: (line: string) => void) {
  return buildTunedModel(VISION_BASE, onLine, VISION_FILE, VISION_TAG);
}

export async function buildTunedModel(
  base: string,
  onLine?: (line: string) => void,
  template = TEMPLATE,
  forcedTag?: string,
  numCtx = parseNumCtx(process.env.FORGE_NUM_CTX)
): Promise<{ tag: string; ok: boolean; error?: string }> {
  const tag = forcedTag ?? tunedTag(base);

  // No explicit size: fit the context to this machine's memory if the base model is already local.
  if (!numCtx && process.env.FORGE_AUTO_CTX !== "0") {
    const root = (process.env.LLM_BASE_URL ?? "http://127.0.0.1:11434/v1").replace(
      /\/v1\/?$/,
      ""
    );
    const fit = await suggestContext(base, root);

    if (fit) {
      numCtx = fit.numCtx;
      onLine?.(`Context ${numCtx} tokens fits ${fit.description}`);
    }
  }

  const dir = await mkdtemp(join(tmpdir(), "forge-modelfile-"));
  const file = join(dir, "Modelfile");

  try {
    await writeFile(
      file,
      renderModelfile(await readFile(template, "utf8"), base, numCtx)
    );

    return await new Promise((resolve) => {
      const child = spawn("ollama", ["create", tag, "-f", file], {
        stdio: ["ignore", "pipe", "pipe"],
      });
      let tail = "";

      const read = (chunk: Buffer) => {
        for (const line of chunk.toString().split(/[\r\n]+/)) {
          if (line.trim()) {
            tail = line.trim();
            onLine?.(tail);
          }
        }
      };

      child.stdout.on("data", read);
      child.stderr.on("data", read);
      child.on("error", () =>
        resolve({
          tag,
          ok: false,
          error: "Could not run `ollama`. Is it installed and on PATH?",
        })
      );
      child.on("close", (code) =>
        resolve({
          tag,
          ok: code === 0,
          error: code === 0 ? undefined : tail || `exit code ${code}`,
        })
      );
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

// `forge setup [base-model]`
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = process.argv[2];
  const vision = arg === "vision";
  const base = vision ? VISION_BASE : arg ?? "qwen3:4b-instruct";

  console.log(
    `Building ${vision ? VISION_TAG : tunedTag(base)} from ${base} ...`
  );

  const result = vision
    ? await buildVisionModel((line) => console.log(line))
    : await buildTunedModel(
        base,
        (line) => console.log(line),
        undefined,
        undefined,
        parseNumCtx(process.argv[3]) ?? parseNumCtx(process.env.FORGE_NUM_CTX)
      );

  if (!result.ok) {
    console.error(`Failed: ${result.error}`);
    process.exit(1);
  }

  console.log(`Done. ${
      vision ? "Image input will use forge-vision automatically." : `Use it with: /model ${result.tag}`
    }`);
}
