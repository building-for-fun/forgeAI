import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { pathToFileURL } from "node:url";

import { safeEnv } from "../security/paths";
import { sandboxed } from "../security/sandbox";

const REQUEST_TIMEOUT_MS = 20_000;

type Pending = {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
};

/** Minimal JSON-RPC 2.0 client for a language server over stdio. */
export class LspClient {
  private proc: ChildProcessWithoutNullStreams;
  private buffer = Buffer.alloc(0);
  private nextId = 1;
  private pending = new Map<number, Pending>();
  private opened = new Map<string, number>();
  private exited = false;

  constructor(argv: readonly string[], private root: string) {
    const [cmd, ...args] = sandboxed(argv, root);

    this.proc = spawn(cmd, args, {
      cwd: root,
      env: safeEnv(),
      stdio: ["pipe", "pipe", "pipe"],
    });

    this.proc.stdout.on("data", (chunk: Buffer) => this.onData(chunk));
    this.proc.stderr.on("data", () => {});
    this.proc.on("error", (error) => this.fail(error));
    this.proc.on("exit", () => {
      this.exited = true;
      this.fail(new Error("Language server exited"));
    });
  }

  private fail(error: Error): void {
    for (const p of this.pending.values()) {
      clearTimeout(p.timer);
      p.reject(error);
    }

    this.pending.clear();
  }

  private onData(chunk: Buffer): void {
    this.buffer = Buffer.concat([this.buffer, chunk]);

    for (;;) {
      const headerEnd = this.buffer.indexOf("\r\n\r\n");
      if (headerEnd < 0) return;

      const length = /Content-Length:\s*(\d+)/i.exec(
        this.buffer.subarray(0, headerEnd).toString("ascii")
      )?.[1];

      if (!length) {
        this.buffer = this.buffer.subarray(headerEnd + 4);
        continue;
      }

      const end = headerEnd + 4 + Number(length);
      if (this.buffer.length < end) return;

      const body = this.buffer.subarray(headerEnd + 4, end).toString("utf8");
      this.buffer = this.buffer.subarray(end);

      try {
        this.onMessage(JSON.parse(body));
      } catch {
        // Ignore malformed frames.
      }
    }
  }

  private onMessage(message: {
    id?: number;
    method?: string;
    result?: unknown;
    error?: { message?: string };
  }): void {
    if (message.id !== undefined && message.method) {
      // Server-to-client request: answer with null so servers don't stall.
      this.write({ jsonrpc: "2.0", id: message.id, result: null });
      return;
    }

    const pending = message.id === undefined ? undefined : this.pending.get(message.id);
    if (!pending) return;

    this.pending.delete(message.id!);
    clearTimeout(pending.timer);

    if (message.error) pending.reject(new Error(message.error.message ?? "LSP error"));
    else pending.resolve(message.result);
  }

  private write(message: object): void {
    const body = JSON.stringify(message);

    if (!this.exited) {
      this.proc.stdin.write(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`);
    }
  }

  request<T = unknown>(method: string, params: object): Promise<T> {
    const id = this.nextId++;

    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Language server timed out on ${method}`));
      }, REQUEST_TIMEOUT_MS);

      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer });
      this.write({ jsonrpc: "2.0", id, method, params });
    });
  }

  notify(method: string, params: object): void {
    this.write({ jsonrpc: "2.0", method, params });
  }

  async initialize(): Promise<void> {
    await this.request("initialize", {
      processId: process.pid,
      rootUri: pathToFileURL(this.root).href,
      workspaceFolders: [{ uri: pathToFileURL(this.root).href, name: "root" }],
      capabilities: {
        textDocument: {
          definition: {},
          references: {},
          hover: { contentFormat: ["plaintext", "markdown"] },
          documentSymbol: { hierarchicalDocumentSymbolSupport: true },
        },
        workspace: { symbol: {} },
      },
    });

    this.notify("initialized", {});
  }

  /** Sends the current file contents; re-sends as a new version if it changed. */
  openDocument(path: string, languageId: string, text: string): string {
    const uri = pathToFileURL(path).href;
    const version = this.opened.get(uri);

    if (version === undefined) {
      this.opened.set(uri, 1);
      this.notify("textDocument/didOpen", {
        textDocument: { uri, languageId, version: 1, text },
      });
    } else {
      this.opened.set(uri, version + 1);
      this.notify("textDocument/didChange", {
        textDocument: { uri, version: version + 1 },
        contentChanges: [{ text }],
      });
    }

    return uri;
  }

  async shutdown(): Promise<void> {
    if (this.exited) return;

    try {
      await this.request("shutdown", {});
      this.notify("exit", {});
    } catch {
      // Fall through to kill.
    }

    this.proc.kill();
  }
}
