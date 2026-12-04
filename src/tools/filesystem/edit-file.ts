
import { removedNames, staleReferenceNote } from "./leftovers";
import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import {
  chmod,
  lstat,
  open,
  realpath,
  rename,
  unlink,
  writeFile,
} from "node:fs/promises";
import {
  dirname,
  isAbsolute,
  relative,
  resolve,
  sep,
} from "node:path";

import { createTwoFilesPatch } from "diff";

import {
  success,
  type PreparedWrite,
} from "../types";

const MAX_FILE_BYTES = 128 * 1024;
const MAX_DIFF_CHARS = 12_000;

export type EditFileInput = {
  path: string;
  oldText: string;
  newText: string;
};

type FileSnapshot = {
  content: string;
  hash: string;
  dev: number;
  ino: number;
  mode: number;
};

function sha256(content: string): string {
  return createHash("sha256")
    .update(content, "utf8")
    .digest("hex");
}

async function resolveSafePath(path: string): Promise<string> {
  if (!path || isAbsolute(path)) {
    throw new Error("A relative file path is required");
  }

  const parts = path.split(/[/\\]/);

  if (
    parts.some(
      (part) =>
        !part ||
        part === "." ||
        part === ".." ||
        part.startsWith(".")
    )
  ) {
    throw new Error("Invalid or protected file path");
  }

  const root = await realpath(process.cwd());
  const target = resolve(root, path);
  const rel = relative(root, target);

  if (
    !rel ||
    rel === ".." ||
    rel.startsWith(`..${sep}`) ||
    isAbsolute(rel)
  ) {
    throw new Error("Path escapes the project");
  }

  // Reject symlinked parent directories.
  let current = root;

  for (const part of parts.slice(0, -1)) {
    current = resolve(current, part);

    const info = await lstat(current);

    if (!info.isDirectory() || info.isSymbolicLink()) {
      throw new Error("Unsafe parent directory");
    }
  }

  const info = await lstat(target);

  if (!info.isFile() || info.isSymbolicLink()) {
    throw new Error("Target must be a regular file");
  }

  return target;
}

async function readSnapshot(path: string): Promise<FileSnapshot> {
  const target = await resolveSafePath(path);

  // O_NOFOLLOW prevents following a symlink at the
  // final path when opening the file.
  const handle = await open(
    target,
    constants.O_RDONLY | constants.O_NOFOLLOW
  );

  try {
    const info = await handle.stat();

    if (!info.isFile()) {
      throw new Error("Target is not a regular file");
    }

    if (info.size > MAX_FILE_BYTES) {
      throw new Error("File exceeds edit size limit");
    }

    const bytes = await handle.readFile();

    if (bytes.byteLength > MAX_FILE_BYTES) {
      throw new Error("File exceeds edit size limit");
    }

    const content = new TextDecoder("utf-8", {
      fatal: true,
    }).decode(bytes);

    if (content.includes("\0")) {
      throw new Error("Binary files are not supported");
    }

    return {
      content,
      hash: sha256(content),
      dev: info.dev,
      ino: info.ino,
      mode: info.mode & 0o777,
    };
  } finally {
    await handle.close();
  }
}

function verifySnapshot(
  expected: FileSnapshot,
  actual: FileSnapshot
): void {
  if (
    actual.hash !== expected.hash ||
    actual.dev !== expected.dev ||
    actual.ino !== expected.ino
  ) {
    throw new Error(
      "Edit conflict: the file changed after preparation. " +
      "Read the file again and prepare a new edit."
    );
  }
}

export type FileEdit = { oldText: string; newText: string };

function applyEdit(
  content: string,
  { oldText, newText }: FileEdit,
  label: string
): string {
  if (!oldText) {
    throw new Error(`${label}oldText must not be empty`);
  }

  if (oldText === newText) {
    throw new Error(`${label}Replacement produces no change`);
  }

  const first = content.indexOf(oldText);

  if (first === -1) {
    throw new Error(`${label}Exact text was not found in the file`);
  }

  if (content.indexOf(oldText, first + oldText.length) !== -1) {
    throw new Error(
      `${label}Exact text occurs more than once; ` +
      "provide a more specific match"
    );
  }

  return (
    content.slice(0, first) +
    newText +
    content.slice(first + oldText.length)
  );
}

export function prepareFileEdit({
  path,
  oldText,
  newText,
}: EditFileInput): Promise<PreparedWrite> {
  return prepareFileEdits({ path, edits: [{ oldText, newText }] });
}

// Edits apply in order, each against the result of the previous one.
// Any failure aborts the whole batch before anything is written.
export async function prepareFileEdits({
  path,
  edits,
}: {
  path: string;
  edits: FileEdit[];
}): Promise<PreparedWrite> {
  if (edits.length === 0) {
    throw new Error("At least one edit is required");
  }

  const original = await readSnapshot(path);

  let updated = original.content;

  edits.forEach((edit, index) => {
    const label = edits.length > 1 ? `Edit ${index + 1}: ` : "";
    updated = applyEdit(updated, edit, label);
  });

  if (updated === original.content) {
    throw new Error("Replacement produces no change");
  }

  if (
    Buffer.byteLength(updated, "utf8") > MAX_FILE_BYTES
  ) {
    throw new Error("Updated file exceeds size limit");
  }

  const patch = createTwoFilesPatch(
    `a/${path}`,
    `b/${path}`,
    original.content,
    updated
  );

  if (patch.length > MAX_DIFF_CHARS) {
    throw new Error(
      "Edit diff is too large for interactive approval"
    );
  }

  return {
    preview: [
      edits.length > 1
        ? `Proposed edits (${edits.length}): ${path}`
        : `Proposed edit: ${path}`,
      "",
      patch,
    ].join("\n"),

    async apply() {
      // Re-resolve the path after approval.
      const target = await resolveSafePath(path);
      const parent = dirname(target);

      const temp = resolve(
        parent,
        `.forge-edit-${randomUUID()}.tmp`
      );

      try {
        // Prepare replacement data separately from the
        // existing file.
        await writeFile(temp, updated, {
          encoding: "utf8",
          flag: "wx",
          mode: original.mode,
        });

        await chmod(temp, original.mode);

        // Check immediately before replacing the file.
        const current = await readSnapshot(path);
        verifySnapshot(original, current);

        // Same-directory rename replaces the working-tree
        // file without touching Git's staging area.
        await rename(temp, target);

        return success(
          `Successfully edited ${path}` +
            (await staleReferenceNote(removedNames(edits, updated)))
        );
      } finally {
        // On success, temp no longer exists.
        // On failure, remove the unused temporary file.
        try {
          await unlink(temp);
        } catch (error) {
          if (
            (error as NodeJS.ErrnoException).code !== "ENOENT"
          ) {
            throw error;
          }
        }
      }
    },
  };
}
