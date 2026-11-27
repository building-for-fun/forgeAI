import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, join, normalize, sep } from "node:path";
import { isSensitivePath } from "../security/paths";

export type FileInfo = {
  path: string;
  symbols: string[];
  imports: string[];
  mtimeMs: number;
};

const SOURCE_EXT = new Set([
  ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".py", ".go", ".rs",
]);
const JS_EXT = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"];
const IGNORED_DIRS = new Set([
  ".git", "node_modules", "dist", "build", "coverage", ".next", ".venv", "vendor", "__pycache__",
]);
const MAX_FILES = 1500;
const MAX_FILE_BYTES = 200_000;
const MAX_SYMBOLS_PER_FILE = 25;

const TS_DECL =
  /^(export\s+)?(?:default\s+)?(?:declare\s+)?(?:async\s+)?(function\*?|class|interface|type|enum|const|let)\s+([A-Za-z_$][\w$]*)/;
const PY_DECL = /^(?:async\s+)?(def|class)\s+([A-Za-z_]\w*)/;
const GO_DECL = /^(?:func\s+(?:\([^)]*\)\s*)?|type\s+)([A-Za-z_]\w*)/;
const RS_DECL = /^(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?(fn|struct|enum|trait)\s+([A-Za-z_]\w*)/;
const JS_IMPORT = /(?:from\s+|import\s+|require\(\s*)["'](\.{1,2}\/[^"']+)["']/g;

function shorten(line: string): string {
  const text = line.replace(/^export\s+(default\s+)?/, "").replace(/\s+/g, " ").trim();
  const isFunction = /^(async\s+)?(function|def|func|fn|pub fn)\b/.test(text);
  // Keep default values in function params; other declarations stop at "=" or "{".
  let cut = isFunction ? text.replace(/\s*\{.*$/, "") : text.replace(/\s*[{=].*$/, "");
  cut = cut.replace(/:\s*$/, "").slice(0, 80);

  const open = (cut.match(/\(/g) ?? []).length - (cut.match(/\)/g) ?? []).length;

  return open > 0 ? `${cut.replace(/[,\s]+$/, "")}…)` : cut;
}

export function extractSymbols(path: string, source: string): string[] {
  const ext = extname(path);
  const found: string[] = [];

  for (const raw of source.split("\n")) {
    if (found.length >= MAX_SYMBOLS_PER_FILE) break;
    // Top-level declarations only: nested ones are noise in a map.
    if (!raw || /^\s/.test(raw)) continue;
    const line = raw.trimEnd();

    if (JS_EXT.includes(ext)) {
      const m = TS_DECL.exec(line);
      // Non-exported consts are rarely worth mapping.
      if (m && (m[1] || !/^(const|let)$/.test(m[2]))) found.push(shorten(line));
    } else if (ext === ".py") {
      if (PY_DECL.test(line)) found.push(shorten(line.replace(/:\s*$/, "")));
    } else if (ext === ".go") {
      if (GO_DECL.test(line)) found.push(shorten(line));
    } else if (ext === ".rs") {
      if (RS_DECL.test(line)) found.push(shorten(line));
    }
  }

  return [...new Set(found)];
}

export function extractImports(path: string, source: string): string[] {
  if (!JS_EXT.includes(extname(path))) return [];

  const out = new Set<string>();

  for (const m of source.matchAll(JS_IMPORT)) {
    out.add(normalize(join(dirname(path), m[1])).split(sep).join("/"));
  }

  return [...out];
}

function walk(root: string, dir = "", out: string[] = []): string[] {
  for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
    if (out.length >= MAX_FILES) break;
    if (entry.isDirectory()) {
      if (!IGNORED_DIRS.has(entry.name) && !entry.name.startsWith(".")) {
        walk(root, join(dir, entry.name), out);
      }
    } else {
      out.push(join(dir, entry.name));
    }
  }

  return out;
}

function listFiles(root: string): string[] {
  try {
    return execFileSync(
      "git",
      ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
      { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 16 * 1024 * 1024 }
    )
      .split("\0")
      .filter(Boolean);
  } catch {
    return walk(root);
  }
}

const cache = new Map<string, FileInfo>();

export function scanProject(root: string): FileInfo[] {
  const files: FileInfo[] = [];

  for (const path of listFiles(root)) {
    if (files.length >= MAX_FILES) break;
    if (!SOURCE_EXT.has(extname(path))) continue;
    if (path.split(/[/\\]/).some((p) => IGNORED_DIRS.has(p) || isSensitivePath(p))) continue;

    const key = `${root}\0${path}`;

    try {
      const stat = statSync(join(root, path));
      if (stat.size > MAX_FILE_BYTES) continue;

      let info = cache.get(key);

      if (!info || info.mtimeMs !== stat.mtimeMs) {
        const source = readFileSync(join(root, path), "utf8");
        info = {
          path: path.split(sep).join("/"),
          symbols: extractSymbols(path, source),
          imports: extractImports(path, source),
          mtimeMs: stat.mtimeMs,
        };
        cache.set(key, info);
      }

      files.push(info);
    } catch {
      // Deleted or unreadable between listing and reading.
    }
  }

  return files;
}

function resolveImport(base: string, known: Set<string>): string | null {
  // TS sources are imported with .js/.mjs extensions or none at all.
  const stripped = base.replace(/\.(m|c)?jsx?$/, "");
  const candidates = [
    base,
    ...JS_EXT.map((e) => stripped + e),
    ...JS_EXT.map((e) => `${base}/index${e}`),
  ];

  return candidates.find((c) => known.has(c)) ?? null;
}

export type RankOptions = { query?: string; path?: string };

export function rankFiles(files: FileInfo[], options: RankOptions = {}): FileInfo[] {
  const known = new Set(files.map((f) => f.path));
  const inDegree = new Map<string, number>();

  for (const file of files) {
    for (const imp of file.imports) {
      const target = resolveImport(imp, known);
      if (target && target !== file.path) {
        inDegree.set(target, (inDegree.get(target) ?? 0) + 1);
      }
    }
  }

  const terms = (options.query ?? "")
    .toLowerCase()
    .split(/[^a-z0-9_]+/)
    .filter((t) => t.length > 2);
  const prefix = options.path?.replace(/^\.\//, "").replace(/\/$/, "");

  return files
    .filter((f) => !prefix || f.path === prefix || f.path.startsWith(`${prefix}/`))
    .map((f) => {
      const hay = `${f.path} ${f.symbols.join(" ")}`.toLowerCase();
      const hits = terms.filter((t) => hay.includes(t)).length;
      const isTest = /(^|\/)(test|tests|__tests__)\/|\.(test|spec)\./.test(f.path);

      return {
        file: f,
        hits,
        score: (inDegree.get(f.path) ?? 0) + hits * 5 + (isTest ? -2 : 0) + Math.min(f.symbols.length, 5) * 0.1,
      };
    })
    .filter((s) => terms.length === 0 || s.hits > 0)
    .sort((a, b) => b.score - a.score || a.file.path.localeCompare(b.file.path))
    .map((s) => s.file);
}

/** Compact map of ranked files and their top-level symbols within a char budget. */
export function renderRepoMap(
  root: string,
  budget: number,
  options: RankOptions = {}
): string {
  const ranked = rankFiles(scanProject(root), options).filter((f) => f.symbols.length > 0);

  if (ranked.length === 0) return "";

  const lines: string[] = [];
  let used = 0;
  let shown = 0;

  for (const file of ranked) {
    const block = `${file.path}\n${file.symbols.map((s) => `  ${s}`).join("\n")}\n`;
    // Once the budget is tight, list remaining files by path only.
    const text = used + block.length > budget && shown > 0 ? `${file.path}\n` : block;

    if (used + text.length > budget) break;

    lines.push(text);
    used += text.length;
    shown++;
  }

  const more = ranked.length - shown;

  return (
    lines.join("") +
    (more > 0 ? `… and ${more} more files (use the repo_map tool with a query or path)\n` : "")
  );
}

/** Small projects fit in a directory listing; a map would only add noise. */
export const MIN_FILES_FOR_MAP = 12;

export function repoMapWorthwhile(root: string): boolean {
  if (process.env.FORGE_REPOMAP === "0") return false;

  return scanProject(root).filter((f) => f.symbols.length > 0).length >= MIN_FILES_FOR_MAP;
}
