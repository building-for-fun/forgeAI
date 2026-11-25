import {
  allProviders,
  providerAvailable,
  PROVIDER_PRESETS,
  providersPath,
  removeProvider,
  saveProvider,
  type ProviderConfig,
} from "../providers";

const HELP = `Usage:
  forge provider list
  forge provider add <name> [--url <baseUrl>] [--key <apiKey> | --key-env <ENV_VAR>]
                            [--models a,b,c] [--context <tokens>]
  forge provider remove <name>

Built-in presets: ${Object.keys(PROVIDER_PRESETS).join(", ")}.
A preset only needs a key: set its env var (e.g. OPENAI_API_KEY) or run
  forge provider add openai --key sk-...
Custom endpoints (any OpenAI-compatible API) need --url.

Use models as provider/model, for example:
  /model openai/gpt-4o        /model plan openrouter/anthropic/claude-sonnet-4
Keys given with --key are stored in ${providersPath()} (mode 600).`;

export function parseProviderArgs(args: string[]): { name?: string; config: Partial<ProviderConfig> } {
  const config: Partial<ProviderConfig> = {};
  let name: string | undefined;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    const value = () => {
      const next = args[++i];
      if (next === undefined) throw new Error(`${arg} needs a value`);
      return next;
    };

    if (arg === "--url") config.baseUrl = value();
    else if (arg === "--key") config.apiKey = value();
    else if (arg === "--key-env") config.apiKeyEnv = value();
    else if (arg === "--models") config.models = value().split(",").map((m) => m.trim()).filter(Boolean);
    else if (arg === "--context") {
      const tokens = Number.parseInt(value(), 10);
      if (!(tokens > 0)) throw new Error("--context must be a positive number of tokens");
      config.contextTokens = tokens;
    } else if (arg.startsWith("--")) throw new Error(`Unknown option: ${arg}`);
    else name ??= arg;
  }

  return { name, config };
}

export async function runProviderCommand(args: string[]): Promise<void> {
  const [command, ...rest] = args;

  if (command === "list") {
    for (const [name, config] of Object.entries(allProviders())) {
      const state = providerAvailable(config) ? "ready" : `needs ${config.apiKeyEnv ?? "key"}`;
      console.log(`${name.padEnd(12)} ${state.padEnd(24)} ${config.baseUrl}`);
    }
  } else if (command === "remove" && rest[0]) {
    console.log(removeProvider(rest[0]) ? `Removed ${rest[0]}` : `${rest[0]} not found in ${providersPath()}`);
  } else if (command === "add") {
    const { name, config } = parseProviderArgs(rest);

    if (!name) {
      console.log(HELP);
      process.exitCode = 1;
      return;
    }

    const base = PROVIDER_PRESETS[name];
    const baseUrl = config.baseUrl ?? base?.baseUrl;

    if (!baseUrl || !/^https?:\/\//.test(baseUrl)) {
      throw new Error(`"${name}" is not a preset; pass --url https://...`);
    }

    saveProvider(name, { ...config, baseUrl });
    console.log(`Saved provider "${name}" to ${providersPath()}. Try: /model ${name}/<model>`);
  } else {
    console.log(HELP);
    process.exitCode = command ? 1 : 0;
  }
}
