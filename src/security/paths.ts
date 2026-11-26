import { basename } from "node:path";

const SENSITIVE_NAMES = [
  /^\.env(\.|$)/,
  /^id_(rsa|dsa|ecdsa|ed25519)(\.pub)?$/,
  /\.(pem|key|p12|pfx|jks|keystore)$/i,
  /^\.(npmrc|pypirc|netrc|pgpass)$/,
  /^credentials(\.|$)/i,
  /^\.git-credentials$/,
];

const SENSITIVE_DIRS = new Set([".git", ".ssh", ".aws", ".gnupg", ".kube"]);

// Takes a project-relative path.
export function isSensitivePath(relativePath: string): boolean {
  const parts = relativePath.split(/[\\/]/).filter(Boolean);

  return (
    parts.some((part) => SENSITIVE_DIRS.has(part)) ||
    SENSITIVE_NAMES.some((pattern) => pattern.test(basename(relativePath)))
  );
}

const SECRET_ENV = /(KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|AUTH|SESSION)/i;

// Environment for child processes with credential-like variables removed.
// FORGE_ALLOW_ENV (comma-separated names) keeps specific ones.
export function safeEnv(
  extra: Record<string, string> = {}
): NodeJS.ProcessEnv {
  const allowed = new Set(
    (process.env.FORGE_ALLOW_ENV ?? "").split(",").map((s) => s.trim())
  );
  const env: NodeJS.ProcessEnv = {};

  for (const [name, value] of Object.entries(process.env)) {
    if (SECRET_ENV.test(name) && !name.startsWith("GIT_CONFIG_") && !allowed.has(name)) continue;
    env[name] = value;
  }

  return { ...env, ...extra };
}
