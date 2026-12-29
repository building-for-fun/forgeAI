import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { join } from "node:path";

import { forgeHome } from "../permissions/trust";
import type { Message } from "./context";
import type { AgentProfile } from "../profiles";
import type { PermissionContextMode } from "./permission-context";

export type SavedSession = {
  id: string;
  root: string;
  title: string;
  updatedAt: string;
  profile?: AgentProfile;
  permissionContextMode?: PermissionContextMode;
  mode: "plan" | "build";
  plan: string | null;
  turns: Message[][];
};

export function newSessionId(): string {
  return randomUUID().slice(0, 8);
}

// Sessions are grouped by project so one repo never resumes another's.
function projectDir(root: string): string {
  const key = createHash("sha256").update(root).digest("hex").slice(0, 16);
  return join(forgeHome(), "sessions", key);
}

export function saveSession(session: SavedSession): void {
  const dir = projectDir(session.root);
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, `${session.id}.json`),
    JSON.stringify(session),
    { mode: 0o600 }
  );
}

/** Newest first. */
export function listSessions(root: string, profile?: AgentProfile): SavedSession[] {
  const dir = projectDir(root);

  if (!existsSync(dir)) {
    return [];
  }

  const sessions: SavedSession[] = [];

  for (const file of readdirSync(dir)) {
    if (!file.endsWith(".json")) continue;

    try {
      const data = JSON.parse(
        readFileSync(join(dir, file), "utf8")
      ) as SavedSession;

      if (data.root === root && Array.isArray(data.turns) &&
          (profile === undefined || (data.profile ?? "code") === profile)) {
        sessions.push(data);
      }
    } catch {
      // Skip unreadable files.
    }
  }

  return sessions.sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt)
  );
}

/**
 * Resolve an explicitly selected conversation without filtering by profile.
 * The caller may resume it with a different agent mode; the session history
 * stays intact while the next turn uses the newly selected profile.
 */
export function findSessionById(root: string, id: string): SavedSession | undefined {
  return listSessions(root).find((session) => session.id === id);
}
