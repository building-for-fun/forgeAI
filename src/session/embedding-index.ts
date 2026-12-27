import { createHash } from "node:crypto";
import { chmodSync, closeSync, lstatSync, mkdirSync, openSync, realpathSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { forgeHome } from "../permissions/trust";

const MAX_ROWS = 256;
const MAX_DIMENSIONS = 4096;
const hash = (value: string) => createHash("sha256").update(value).digest("hex");

export type EmbeddingIndex = {
  get(input: string, dimensions: number): number[] | undefined;
  put(input: string, vector: readonly number[]): boolean;
  close(): void;
};
export type OpenEmbeddingIndex = { mode: "sqlite" | "unavailable"; index?: EmbeddingIndex };

function validVector(vector: readonly number[]): boolean {
  if (!vector.length || vector.length > MAX_DIMENSIONS || vector.some(x => !Number.isFinite(x))) return false;
  const norm = Math.hypot(...vector);
  return Number.isFinite(norm) && norm > 0;
}

/** Derived vectors can still reveal source information; store only when
 * explicitly requested by the caller. Never store queries or raw passages.
 * The caller supplies a verified model identity and the exact document input. */
export async function openEmbeddingIndex(
  identity: string, root = process.cwd(), home = forgeHome(),
): Promise<OpenEmbeddingIndex> {
  if (!identity) return { mode:"unavailable" };
  let db: DatabaseSync | undefined;
  try {
    const { DatabaseSync } = await import("node:sqlite");
    const namespace = hash(realpathSync(root));
    const dir = join(home, "embeddings");
    mkdirSync(dir, { recursive:true, mode:0o700 });
    const info = lstatSync(dir);
    if (info.isSymbolicLink() || !info.isDirectory()) return { mode:"unavailable" };
    if (process.platform !== "win32" && (process.getuid?.() !== info.uid || (info.mode & 0o077) !== 0)) return { mode:"unavailable" };
    const file = join(dir, namespace + ".sqlite");
    try { closeSync(openSync(file,"wx",0o600)); } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
    const safeFile = (path: string) => {
      const info = lstatSync(path);
      return info.isFile() && !info.isSymbolicLink() && info.nlink === 1 &&
        (process.platform === "win32" || (process.getuid?.() === info.uid && (info.mode & 0o077) === 0));
    };
    if (!safeFile(file)) return { mode:"unavailable" };
    for (const suffix of ["-journal","-wal","-shm"]) {
      try { if (!safeFile(file+suffix)) return { mode:"unavailable" }; }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
    }
    if (process.platform !== "win32") chmodSync(file,0o600);
    const database = new DatabaseSync(file);
    db = database;
    database.exec("PRAGMA busy_timeout=100; PRAGMA trusted_schema=OFF; PRAGMA secure_delete=ON; CREATE TABLE IF NOT EXISTS vectors (id TEXT PRIMARY KEY,payload BLOB NOT NULL,touched INTEGER NOT NULL)");
    const select = database.prepare("SELECT payload FROM vectors WHERE id = ? AND length(payload) <= ?");
    const touch = database.prepare("UPDATE vectors SET touched = ? WHERE id = ?");
    const insert = database.prepare("INSERT OR REPLACE INTO vectors(id,payload,touched) VALUES(?,?,?)");
    const prune = database.prepare("DELETE FROM vectors WHERE id NOT IN (SELECT id FROM vectors ORDER BY touched DESC,id LIMIT ?)");
    const key = (input: string) => hash(JSON.stringify(["embedding-cache-v1",namespace,identity,input]));
    return { mode:"sqlite",index:{
      get(input,dimensions) {
        if (!Number.isInteger(dimensions) || dimensions <= 0 || dimensions > MAX_DIMENSIONS) return undefined;
        try {
          const id = key(input), row = select.get(id,MAX_DIMENSIONS*8);
          if (!(row?.payload instanceof Uint8Array) || row.payload.byteLength !== dimensions*8) return undefined;
          const bytes = Buffer.from(row.payload);
          const vector = Array.from({length:dimensions},(_,i)=>bytes.readDoubleLE(i*8));
          if (!validVector(vector)) return undefined;
          touch.run(Date.now(),id);
          return vector;
        } catch { return undefined; }
      },
      put(input,vector) {
        if (!validVector(vector)) return false;
        try {
          const bytes = Buffer.alloc(vector.length*8);
          vector.forEach((value,i)=>bytes.writeDoubleLE(value,i*8));
          insert.run(key(input),bytes,Date.now());
          prune.run(MAX_ROWS);
          return true;
        } catch { return false; }
      },
      close() { try { database.close(); } catch { /* best effort */ } },
    }};
  } catch {
    try { db?.close(); } catch { /* best effort */ }
    return { mode:"unavailable" };
  }
}
