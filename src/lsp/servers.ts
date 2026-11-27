import { spawnSync } from "node:child_process";
import { extname } from "node:path";

export type ServerSpec = {
  id: string;
  argv: string[];
  languageId: (ext: string) => string;
  extensions: string[];
  install: string;
};

const SERVERS: ServerSpec[] = [
  {
    id: "typescript",
    argv: ["typescript-language-server", "--stdio"],
    extensions: [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".mts", ".cts"],
    languageId: (e) =>
      ({ ".ts": "typescript", ".mts": "typescript", ".cts": "typescript", ".tsx": "typescriptreact", ".jsx": "javascriptreact" }[e] ?? "javascript"),
    install: "npm i -g typescript-language-server typescript",
  },
  {
    id: "python",
    argv: ["pyright-langserver", "--stdio"],
    extensions: [".py"],
    languageId: () => "python",
    install: "npm i -g pyright",
  },
  {
    id: "go",
    argv: ["gopls"],
    extensions: [".go"],
    languageId: () => "go",
    install: "go install golang.org/x/tools/gopls@latest",
  },
  {
    id: "rust",
    argv: ["rust-analyzer"],
    extensions: [".rs"],
    languageId: () => "rust",
    install: "rustup component add rust-analyzer",
  },
];

/** FORGE_LSP_<ID> overrides the command, e.g. FORGE_LSP_TYPESCRIPT="my-server --stdio". */
export function serverFor(path: string): ServerSpec | null {
  const spec = SERVERS.find((s) => s.extensions.includes(extname(path).toLowerCase()));
  if (!spec) return null;

  const override = process.env[`FORGE_LSP_${spec.id.toUpperCase()}`]?.trim();

  return override ? { ...spec, argv: override.split(/\s+/) } : spec;
}

export function serverInstalled(spec: ServerSpec): boolean {
  const finder = process.platform === "win32" ? "where" : "which";

  return spawnSync(finder, [spec.argv[0]], { stdio: "ignore" }).status === 0;
}

export function listServers(): { id: string; command: string; installed: boolean }[] {
  return SERVERS.map((s) => {
    const spec = serverFor(`x${s.extensions[0]}`) ?? s;

    return { id: s.id, command: spec.argv.join(" "), installed: serverInstalled(spec) };
  });
}
