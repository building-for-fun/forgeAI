import { readFile } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { isSensitivePath } from "../security/paths";
import { LspClient } from "./client";
import { serverFor, serverInstalled } from "./servers";

type Position = { line: number; character: number };
type Range = { start: Position; end: Position };
type Location = { uri?: string; range?: Range; targetUri?: string; targetSelectionRange?: Range };
type Symbol = { name: string; kind: number; range?: Range; location?: Location; children?: Symbol[]; containerName?: string };

export type LspAction = "definition" | "references" | "hover" | "symbols" | "workspace_symbols";

const clients = new Map<string, Promise<LspClient>>();
const KINDS = ["", "file", "module", "namespace", "package", "class", "method", "property", "field", "constructor", "enum", "interface", "function", "variable", "constant", "string", "number", "boolean", "array", "object", "key", "null", "enum member", "struct", "event", "operator", "type param"];

function projectPath(path: string): { full: string; rel: string } {
  const root = process.cwd();
  if (isAbsolute(path)) throw new Error("Absolute paths are not allowed");

  const full = resolve(root, path);
  const rel = relative(root, full);

  if (rel === ".." || rel.startsWith("../") || isAbsolute(rel)) {
    throw new Error("Access outside the project is not allowed");
  }
  if (isSensitivePath(rel)) throw new Error("Access to sensitive project files is not allowed");

  return { full, rel };
}

async function clientFor(id: string, argv: string[]): Promise<LspClient> {
  const key = `${process.cwd()}::${id}`;
  let client = clients.get(key);

  if (!client) {
    client = (async () => {
      const c = new LspClient(argv, process.cwd());
      await c.initialize();
      return c;
    })();

    clients.set(key, client);
    client.catch(() => clients.delete(key));
  }

  return client;
}

export async function stopLspServers(): Promise<void> {
  const all = [...clients.values()];
  clients.clear();

  await Promise.all(all.map((c) => c.then((x) => x.shutdown()).catch(() => {})));
}

process.once("exit", () => void stopLspServers());

function where(uri: string | undefined, range: Range | undefined): string {
  if (!uri || !range) return "(unknown location)";

  let file = uri;

  try {
    file = relative(process.cwd(), fileURLToPath(uri));
  } catch {
    // Keep the raw URI.
  }

  return `${file}:${range.start.line + 1}:${range.start.character + 1}`;
}

const asLocations = (raw: unknown): Location[] =>
  (Array.isArray(raw) ? raw : raw ? [raw] : []) as Location[];

function formatLocations(raw: unknown, cap = 50): string {
  const locations = asLocations(raw).map((l) =>
    l.targetUri ? where(l.targetUri, l.targetSelectionRange) : where(l.uri, l.range)
  );

  if (locations.length === 0) return "No results.";

  const shown = locations.slice(0, cap).join("\n");

  return locations.length > cap ? `${shown}\n… ${locations.length - cap} more` : shown;
}

function formatSymbols(symbols: Symbol[], depth = 0, out: string[] = []): string[] {
  for (const s of symbols) {
    const range = s.range ?? s.location?.range;
    const line = range ? `:${range.start.line + 1}` : "";
    const loc = s.location?.uri ? `  ${where(s.location.uri, s.location.range)}` : "";

    out.push(`${"  ".repeat(depth)}${KINDS[s.kind] ?? "symbol"} ${s.name}${s.location ? loc : line}`);
    if (s.children) formatSymbols(s.children, depth + 1, out);
  }

  return out;
}

function hoverText(raw: unknown): string {
  const contents = (raw as { contents?: unknown } | null)?.contents;
  if (!contents) return "No hover information.";

  const part = (c: unknown): string =>
    typeof c === "string" ? c : ((c as { value?: string })?.value ?? "");

  return (Array.isArray(contents) ? contents.map(part).join("\n\n") : part(contents)).trim() || "No hover information.";
}

export async function lspQuery(input: {
  action: LspAction;
  path?: string;
  line?: number;
  character?: number;
  query?: string;
}): Promise<string> {
  // Workspace symbols don't need a file; use any path's server, else TypeScript.
  const probe = input.path ?? "x.ts";
  const spec = serverFor(probe);

  if (!spec) return `No language server is configured for ${input.path}.`;
  if (!serverInstalled(spec)) {
    return `Language server '${spec.argv[0]}' is not installed. Install it with: ${spec.install}\n` +
      "Fall back to search_files / read_file meanwhile.";
  }

  const client = await clientFor(spec.id, spec.argv);

  if (input.action === "workspace_symbols") {
    const result = await client.request<Symbol[] | null>("workspace/symbol", { query: input.query ?? "" });
    const lines = formatSymbols(result ?? []);

    return lines.length ? lines.slice(0, 50).join("\n") : "No results.";
  }

  if (!input.path) throw new Error("path is required for this action");

  const { full, rel } = projectPath(input.path);
  const text = await readFile(full, "utf8");
  const uri = client.openDocument(full, spec.languageId(full.slice(full.lastIndexOf(".")).toLowerCase()), text);
  const textDocument = { uri };

  if (input.action === "symbols") {
    const result = await client.request<Symbol[] | null>("textDocument/documentSymbol", { textDocument });
    const lines = formatSymbols(result ?? []);

    return lines.length ? lines.join("\n") : `No symbols in ${rel}.`;
  }

  if (!input.line || !input.character) {
    throw new Error("line and character (1-based) are required for this action");
  }

  const position = { line: input.line - 1, character: input.character - 1 };

  if (input.action === "definition") {
    return formatLocations(await client.request("textDocument/definition", { textDocument, position }));
  }

  if (input.action === "references") {
    return formatLocations(
      await client.request("textDocument/references", { textDocument, position, context: { includeDeclaration: true } })
    );
  }

  return hoverText(await client.request("textDocument/hover", { textDocument, position }));
}

export type WorkspaceEdit = {
  changes?: Record<string, { range: Range; newText: string }[]>;
  documentChanges?: ({ textDocument?: { uri: string }; edits?: { range: Range; newText: string }[]; kind?: string })[];
};

// Asks the server for the edits of a symbol rename; nothing is written here.
export async function lspRenameEdit(input: {
  path: string;
  line: number;
  character: number;
  newName: string;
}): Promise<WorkspaceEdit | null> {
  const spec = serverFor(input.path);

  if (!spec) throw new Error(`No language server is configured for ${input.path}.`);
  if (!serverInstalled(spec)) {
    throw new Error(`Language server '${spec.argv[0]}' is not installed. Install it with: ${spec.install}`);
  }

  const client = await clientFor(spec.id, spec.argv);
  const { full } = projectPath(input.path);
  const text = await readFile(full, "utf8");
  const uri = client.openDocument(full, spec.languageId(full.slice(full.lastIndexOf(".")).toLowerCase()), text);

  return client.request<WorkspaceEdit | null>("textDocument/rename", {
    textDocument: { uri },
    position: { line: input.line - 1, character: input.character - 1 },
    newName: input.newName,
  });
}
