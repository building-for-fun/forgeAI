import { createHash } from "node:crypto";
import { chmodSync, closeSync, lstatSync, mkdirSync, openSync, realpathSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { forgeHome } from "../permissions/trust";

const VERSION = "lexical-v1";
const MAX_ROWS = 64;
const MAX_PAYLOAD = 1024 * 1024;
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const HASH = /^[a-f0-9]{64}$/;
export type IndexedChunk = { length: number; freq: [string, number][]; heading: string[] };
export type LexicalIndex = {
  key(term: string): string;
  get(text: string, chunkLimit: number, chunkCount: number): IndexedChunk[] | undefined;
  put(text: string, chunkLimit: number, chunks: IndexedChunk[]): boolean;
  close(): void;
};
export type IndexMode = "disabled" | "unavailable" | "sqlite";
export type OpenIndex = { mode: IndexMode; index?: LexicalIndex };

function validChunks(value: unknown, count: number): value is IndexedChunk[] {
  return Array.isArray(value) && value.length === count && value.every(chunk =>
    chunk && Number.isSafeInteger(chunk.length) && chunk.length >= 0 &&
    Array.isArray(chunk.freq) && chunk.freq.every((pair: unknown) =>
      Array.isArray(pair) && pair.length === 2 && typeof pair[0] === "string" &&
      HASH.test(pair[0]) && Number.isSafeInteger(pair[1]) && pair[1] > 0) &&
    Array.isArray(chunk.heading) && chunk.heading.every((key: unknown) => typeof key === "string" && HASH.test(key)));
}

/** Optional, local SQLite cache of derived lexical metadata only.
 * Never returns source text, and never replaces authorized file reads.
 * The content fingerprint includes the redacted text and ranking schema/budget.
 */
export async function openLexicalIndex(
  root = process.cwd(), home = forgeHome()
): Promise<OpenIndex> {
  if (!/^(?:1|on|true)$/i.test(process.env.FORGE_INDEX ?? "") ||
      /^(?:0|off|false)$/i.test(process.env.FORGE_REDACT ?? "")) return { mode: "disabled" };
  let db: DatabaseSync | undefined;
  try {
    // Older Node 22 builds may not have the SQLite API. Do not require it at startup.
    const { DatabaseSync } = await import("node:sqlite");
    const namespace = hash(realpathSync(root));
    const dir = join(home, "index");
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const info = lstatSync(dir);
    if (info.isSymbolicLink() || !info.isDirectory()) return { mode: "unavailable" };
    const file = join(dir, namespace + ".sqlite");
    try { closeSync(openSync(file, "wx", 0o600)); } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
    const fileInfo = lstatSync(file);
    if (!fileInfo.isFile() || fileInfo.isSymbolicLink()) return { mode: "unavailable" };
    if (process.platform !== "win32") {
      if (process.getuid?.() !== fileInfo.uid) return { mode: "unavailable" };
      chmodSync(file, 0o600);
    }
    const database = new DatabaseSync(file);
    db = database;
    database.exec("PRAGMA busy_timeout=100; PRAGMA trusted_schema=OFF; CREATE TABLE IF NOT EXISTS lexical_cache (id TEXT PRIMARY KEY, payload TEXT NOT NULL, touched INTEGER NOT NULL)");
    const select = database.prepare("SELECT payload FROM lexical_cache WHERE id = ?");
    const touch = database.prepare("UPDATE lexical_cache SET touched = ? WHERE id = ?");
    const insert = database.prepare("INSERT OR REPLACE INTO lexical_cache (id, payload, touched) VALUES (?, ?, ?)");
    const prune = database.prepare("DELETE FROM lexical_cache WHERE id NOT IN (SELECT id FROM lexical_cache ORDER BY touched DESC, id LIMIT ?)");
    const contentKey = (text: string, chunkLimit: number) => hash(VERSION + "\0" + chunkLimit + "\0" + text);
    return { mode: "sqlite", index: {
      key: term => hash(namespace + "\0" + term),
      get(text, chunkLimit, chunkCount) {
        try {
          const id = contentKey(text, chunkLimit);
          const row = select.get(id);
          if (!row || typeof row.payload !== "string" || Buffer.byteLength(row.payload) > MAX_PAYLOAD) return undefined;
          const chunks: unknown = JSON.parse(row.payload);
          if (!validChunks(chunks, chunkCount)) return undefined;
          touch.run(Date.now(), id);
          return chunks;
        } catch { return undefined; }
      },
      put(text, chunkLimit, chunks) {
        try {
          const payload = JSON.stringify(chunks);
          if (Buffer.byteLength(payload) > MAX_PAYLOAD) return false;
          insert.run(contentKey(text, chunkLimit), payload, Date.now());
          prune.run(MAX_ROWS);
          return true;
        } catch { return false; }
      },
      close() { try { database.close(); } catch { /* best effort */ } },
    } };
  } catch {
    try { db?.close(); } catch { /* best effort */ }
    return { mode: "unavailable" };
  }
}
