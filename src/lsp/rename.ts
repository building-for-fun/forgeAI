import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { relative } from "node:path";
import { fileURLToPath } from "node:url";

import { createTwoFilesPatch } from "diff";

import { isSensitivePath } from "../security/paths";
import { failure, success, type PreparedWrite } from "../tools/types";
import { lspRenameEdit, type WorkspaceEdit } from "./manager";

const MAX_FILES = 25;
const MAX_FILE_BYTES = 256 * 1024;
const MAX_DIFF_CHARS = 12_000;

type TextEdit = { range: { start: { line: number; character: number }; end: { line: number; character: number } }; newText: string };

const sha = (text: string) => createHash("sha256").update(text).digest("hex");

function offsetOf(text: string, line: number, character: number): number {
  let offset = 0;

  for (let i = 0; i < line; i++) {
    const next = text.indexOf("\n", offset);

    if (next === -1) throw new Error("Server returned an edit beyond the end of a file");
    offset = next + 1;
  }

  return offset + character;
}

export function applyTextEdits(text: string, edits: TextEdit[]): string {
  const spans = edits
    .map((e) => ({
      start: offsetOf(text, e.range.start.line, e.range.start.character),
      end: offsetOf(text, e.range.end.line, e.range.end.character),
      newText: e.newText,
    }))
    .sort((a, b) => b.start - a.start);

  let out = text;
  let limit = Infinity;

  for (const s of spans) {
    if (s.end > limit || s.start > s.end) throw new Error("Server returned overlapping edits");
    out = out.slice(0, s.start) + s.newText + out.slice(s.end);
    limit = s.start;
  }

  return out;
}

function groupEdits(edit: WorkspaceEdit): Map<string, TextEdit[]> {
  const byUri = new Map<string, TextEdit[]>();
  const add = (uri: string, edits: TextEdit[]) => byUri.set(uri, [...(byUri.get(uri) ?? []), ...edits]);

  for (const [uri, edits] of Object.entries(edit.changes ?? {})) add(uri, edits);

  for (const change of edit.documentChanges ?? []) {
    if (change.kind) throw new Error(`Rename wants a file operation (${change.kind}), which is not supported`);
    if (change.textDocument && change.edits) add(change.textDocument.uri, change.edits);
  }

  return byUri;
}

function projectFile(uri: string): { full: string; rel: string } {
  const full = fileURLToPath(uri);
  const rel = relative(process.cwd(), full);

  if (rel === ".." || rel.startsWith("../") || rel.startsWith("/")) {
    throw new Error(`Rename would edit a file outside the project: ${rel}`);
  }
  if (isSensitivePath(rel) || rel.split("/").some((part) => part.startsWith("."))) {
    throw new Error(`Rename would edit a protected file: ${rel}`);
  }

  return { full, rel };
}

export async function prepareLspRename(input: {
  path: string;
  line: number;
  character: number;
  newName: string;
}): Promise<PreparedWrite> {
  const edit = await lspRenameEdit(input);
  const grouped = edit ? groupEdits(edit) : new Map<string, TextEdit[]>();

  if (grouped.size === 0) throw new Error("The language server returned no rename edits for that position");
  if (grouped.size > MAX_FILES) throw new Error(`Rename touches ${grouped.size} files (limit ${MAX_FILES})`);

  const files: { full: string; rel: string; before: string; after: string }[] = [];

  for (const [uri, edits] of grouped) {
    const { full, rel } = projectFile(uri);
    const before = await readFile(full, "utf8");

    if (Buffer.byteLength(before) > MAX_FILE_BYTES) throw new Error(`${rel} exceeds the rename size limit`);

    const after = applyTextEdits(before, edits);

    if (after !== before) files.push({ full, rel, before, after });
  }

  if (files.length === 0) throw new Error("Rename produces no change");

  const patch = files.map((f) => createTwoFilesPatch(`a/${f.rel}`, `b/${f.rel}`, f.before, f.after)).join("\n");

  if (patch.length > MAX_DIFF_CHARS) throw new Error("Rename diff is too large for interactive approval");

  return {
    preview: `Rename to '${input.newName}' across ${files.length} file(s):\n\n${patch}`,

    async apply() {
      // Verify everything first so a conflict never leaves a half-applied rename.
      for (const f of files) {
        if (sha(await readFile(f.full, "utf8")) !== sha(f.before)) {
          return failure(`Rename conflict: ${f.rel} changed after preparation. Prepare the rename again.`);
        }
      }

      for (const f of files) await writeFile(f.full, f.after, "utf8");

      return success(`Renamed to '${input.newName}' in ${files.length} file(s): ${files.map((f) => f.rel).join(", ")}`);
    },
  };
}
