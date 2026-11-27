import { execFile } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";

import {
  extractImagePaths,
  isImagePath,
  loadImageFile,
  type ImageInput,
} from "../images";

const execFileAsync = promisify(execFile);

// Keep attachments small: the session rejects active
// requests that exceed its context budget.
export const MAX_ATTACHMENT_CHARS = 2_000;
export const MAX_TOTAL_ATTACHMENT_CHARS = 4_000;

const SKIP_DIRS = new Set([".git", "node_modules", "dist"]);

export function isProtectedPath(path: string): boolean {
  return path
    .split("/")
    .some(
      (part) =>
        part === ".git" ||
        part === "node_modules" ||
        part.startsWith(".env")
    );
}

async function walk(
  root: string,
  dir = "",
  out: string[] = []
): Promise<string[]> {
  const entries = await readdir(join(root, dir), {
    withFileTypes: true,
  });

  for (const entry of entries) {
    if (SKIP_DIRS.has(entry.name)) {
      continue;
    }

    const rel = dir ? `${dir}/${entry.name}` : entry.name;

    if (entry.isDirectory()) {
      await walk(root, rel, out);
    } else if (entry.isFile()) {
      out.push(rel);
    }
  }

  return out;
}

export async function listProjectFiles(
  root = process.cwd()
): Promise<string[]> {
  let files: string[];

  try {
    const { stdout } = await execFileAsync(
      "git",
      ["ls-files", "--cached", "--others", "--exclude-standard"],
      { cwd: root, maxBuffer: 16 * 1024 * 1024 }
    );

    files = stdout.split("\n").filter(Boolean);
  } catch {
    files = await walk(root);
  }

  return files.filter((file) => !isProtectedPath(file));
}

/**
 * Subsequence fuzzy score; higher is better, null means no match.
 * Rewards consecutive characters, word boundaries and basename hits.
 */
export function fuzzyScore(
  query: string,
  path: string
): number | null {
  const q = query.toLowerCase();
  const p = path.toLowerCase();

  if (!q) {
    return 0;
  }

  const baseStart = p.lastIndexOf("/") + 1;
  let score = 0;
  let from = 0;
  let previous = -2;

  for (const char of q) {
    const index = p.indexOf(char, from);

    if (index === -1) {
      return null;
    }

    if (index === previous + 1) {
      score += 5;
    }

    if (index === 0 || "/-_.".includes(p[index - 1])) {
      score += 3;
    }

    if (index >= baseStart) {
      score += 2;
    }

    previous = index;
    from = index + 1;
  }

  if (p.slice(baseStart).includes(q)) {
    score += 15;
  }

  // Prefer shorter paths among equal matches.
  return score - path.length * 0.01;
}

/** Files changed in the working tree, then touched by recent commits. */
export async function recentFiles(root = process.cwd()): Promise<string[]> {
  const run = async (args: string[]): Promise<string[]> => {
    try {
      const { stdout } = await execFileAsync("git", args, {
        cwd: root,
        maxBuffer: 4 * 1024 * 1024,
      });
      return stdout.split("\n").filter(Boolean);
    } catch {
      return [];
    }
  };

  const status = (await run(["status", "--porcelain", "-uall"]))
    .map((line) => line.slice(3).replace(/^.* -> /, ""));
  const logged = await run(["log", "-n", "15", "--name-only", "--pretty=format:"]);

  return [...new Set([...status, ...logged])].filter((f) => !isProtectedPath(f));
}

export function findFiles(
  query: string,
  files: readonly string[],
  limit = 8,
  recent: readonly string[] = []
): string[] {
  const rank = new Map(recent.map((file, i) => [file, i]));
  const boost = (file: string): number => {
    const i = rank.get(file);
    return i === undefined ? 0 : Math.max(1, 8 - i * 0.1);
  };

  if (!query) {
    // Nothing typed yet: what you were just working on comes first.
    const known = new Set(files);
    const first = recent.filter((file) => known.has(file));
    const rest = files.filter((file) => !rank.has(file));
    return [...first, ...rest].slice(0, limit);
  }

  return files
    .map((file) => {
      const score = fuzzyScore(query, file);
      return { file, score: score === null ? null : score + boost(file) };
    })
    .filter(
      (entry): entry is { file: string; score: number } =>
        entry.score !== null
    )
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((entry) => entry.file);
}

/** The `@token` being typed at the end of the input, if any. */
export function activeMention(
  value: string
): { query: string; start: number } | null {
  const match = /(^|\s)@(\S*)$/.exec(value);

  if (!match) {
    return null;
  }

  return {
    query: match[2],
    start: match.index + match[1].length,
  };
}

export function completeMention(
  value: string,
  path: string
): string {
  const mention = activeMention(value);

  if (!mention) {
    return value;
  }

  return `${value.slice(0, mention.start)}@${path} `;
}

/** Distinct `@path` mentions that match known project files. */
export function extractMentions(
  prompt: string,
  files: ReadonlySet<string>
): string[] {
  const found: string[] = [];

  for (const match of prompt.matchAll(/(?:^|\s)@(\S+)/g)) {
    const path = match[1].replace(/[.,;:!?)]+$/, "");

    if (files.has(path) && !found.includes(path)) {
      found.push(path);
    }
  }

  return found;
}

export type Attachment = { path: string; truncated: boolean };

const MAX_URL_MENTIONS = 2;
export const MAX_IMAGES = 4;

/** Distinct `@https://...` mentions, capped. */
export function extractUrlMentions(prompt: string): string[] {
  const found: string[] = [];

  for (const match of prompt.matchAll(/(?:^|\s)@(https?:\/\/\S+)/g)) {
    const url = match[1].replace(/[.,;:!?)]+$/, "");

    if (!found.includes(url) && found.length < MAX_URL_MENTIONS) {
      found.push(url);
    }
  }

  return found;
}

type Fetcher = (url: string) => Promise<string>;

async function defaultFetcher(url: string): Promise<string> {
  const { webFetchTool } = await import("../tools/web/web-fetch");
  return webFetchTool(url);
}

/** Appends the contents of mentioned files to the prompt sent to the model. */
export async function expandMentions(
  prompt: string,
  files: ReadonlySet<string>,
  root = process.cwd(),
  fetchUrl: Fetcher = defaultFetcher
): Promise<{
  prompt: string;
  attachments: Attachment[];
  images: ImageInput[];
}> {
  const attachments: Attachment[] = [];
  const blocks: string[] = [];
  let remaining = MAX_TOTAL_ATTACHMENT_CHARS;

  for (const path of extractMentions(prompt, files)) {
    if (isImagePath(path)) {
      continue;
    }

    if (remaining <= 0) {
      break;
    }

    let content: string;

    try {
      content = await readFile(join(root, path), "utf8");
    } catch {
      continue;
    }

    const limit = Math.min(MAX_ATTACHMENT_CHARS, remaining);
    const truncated = content.length > limit;

    remaining -= Math.min(content.length, limit);

    blocks.push(
      `<file path="${path}">\n` +
        content.slice(0, limit) +
        (truncated ? "\n[truncated]" : "") +
        "\n</file>"
    );

    attachments.push({ path, truncated });
  }

  for (const url of extractUrlMentions(prompt)) {
    if (remaining <= 0) {
      break;
    }

    let content: string;

    try {
      content = await fetchUrl(url);
    } catch {
      continue;
    }

    const limit = Math.min(MAX_ATTACHMENT_CHARS, remaining);
    const truncated = content.length > limit;

    remaining -= Math.min(content.length, limit);

    blocks.push(
      `<url href="${url}">\n` +
        content.slice(0, limit) +
        (truncated ? "\n[truncated]" : "") +
        "\n</url>"
    );

    attachments.push({ path: url, truncated });
  }

  const images: ImageInput[] = [];

  for (const path of extractImagePaths(prompt).slice(0, MAX_IMAGES)) {
    const image = await loadImageFile(path, root);

    if (image) {
      images.push(image);
      attachments.push({ path: `${path} (image)`, truncated: false });
    }
  }

  return {
    images,
    prompt:
      blocks.length > 0
        ? `${prompt}\n\nAttached context:\n${blocks.join("\n")}`
        : prompt,
    attachments,
  };
}
