import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline";
import type { Readable } from "node:stream";
import type { ApprovalRequest } from "./manager";

export const DESKTOP_FILE_TOOLS = ["read_file","list_files","glob_files","search_files","create_file","edit_file","multi_edit_file"] as const;
const WRITE_TOOLS = new Set<string>(DESKTOP_FILE_TOOLS.slice(4));
type Emit = (record: object) => void;

/** Private, line-delimited stdin protocol for UI clients; never accepts a
 * model-generated decision. Missing, malformed, stale or timed-out input denies. */
export class ApprovalStream {
  private readonly lines;
  private readonly reader;
  private closed = false;
  constructor(private readonly input: Readable, private readonly emit: Emit, private readonly waitMs = 300_000) {
    this.reader = createInterface({input, terminal:false, crlfDelay:Infinity});
    this.lines = this.reader[Symbol.asyncIterator]();
    input.on("error", () => this.close());
  }
  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.reader.close();
    this.input.pause();
  }
  private async frame(timeout: number): Promise<Record<string,unknown> | null> {
    if (this.closed) return null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const line = await Promise.race([
        this.lines.next(),
        new Promise<null>(resolve => { timer=setTimeout(()=>resolve(null), timeout); }),
      ]);
      if (!line || line.done || Buffer.byteLength(line.value,"utf8") > 512 * 1024) { this.close(); return null; }
      const value:unknown = JSON.parse(line.value);
      if (!value || typeof value !== "object" || Array.isArray(value)) { this.close(); return null; }
      return value as Record<string,unknown>;
    } catch { this.close(); return null; }
    finally { if (timer) clearTimeout(timer); }
  }
  async prompt(): Promise<string> {
    const frame = await this.frame(15_000);
    if (frame?.type === "prompt" && typeof frame.prompt === "string" &&
        Buffer.byteLength(frame.prompt,"utf8") <= 128_000) return frame.prompt.trim();
    this.close();
    return "";
  }
  async approve(request: ApprovalRequest): Promise<boolean> {
    if (this.closed || !WRITE_TOOLS.has(request.tool) || !request.preview.trim() ||
        Buffer.byteLength(request.preview,"utf8") > 128_000) return false;
    const requestId = randomUUID();
    this.emit({type:"approval.request",requestId,tool:request.tool,preview:request.preview});
    let approved=false;
    try {
      const frame = await this.frame(this.waitMs);
      if (frame?.type === "approval.decision" && frame.requestId === requestId && typeof frame.approved === "boolean") {
        approved=frame.approved;
      } else this.close();
      return approved;
    } finally { this.emit({type:"approval.resolved",requestId,approved}); }
  }
}
