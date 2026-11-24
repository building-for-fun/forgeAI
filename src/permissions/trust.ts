import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

type ProjectRecord = {
  trusted: boolean;
  grants: string[];
};

type TrustFile = {
  projects: Record<string, ProjectRecord>;
};

export function forgeHome(): string {
  return process.env.FORGE_HOME || join(homedir(), ".forge");
}

/** Git top-level when inside a repo, otherwise the real cwd. */
export function resolveProjectRoot(cwd = process.cwd()): string {
  const real = realpathSync(cwd);

  try {
    return realpathSync(
      execFileSync("git", ["rev-parse", "--show-toplevel"], {
        cwd: real,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
        timeout: 3000,
      }).trim()
    );
  } catch {
    return real;
  }
}

/**
 * Trust and "always allow" grants, stored per project root in
 * ~/.forge/trust.json. A grant made in one project never applies
 * to another.
 */
export class ProjectTrust {
  constructor(
    readonly root: string,
    private readonly file = join(forgeHome(), "trust.json")
  ) {}

  private read(): TrustFile {
    try {
      if (existsSync(this.file)) {
        const data = JSON.parse(readFileSync(this.file, "utf8"));

        if (data && typeof data.projects === "object") {
          return data as TrustFile;
        }
      }
    } catch {
      // A corrupt file is treated as "nothing trusted".
    }

    return { projects: {} };
  }

  private update(change: (record: ProjectRecord) => void): void {
    const data = this.read();
    const record = data.projects[this.root] ?? {
      trusted: false,
      grants: [],
    };

    change(record);
    data.projects[this.root] = record;

    mkdirSync(dirname(this.file), { recursive: true });
    writeFileSync(this.file, JSON.stringify(data, null, 2), {
      mode: 0o600,
    });
  }

  private record(): ProjectRecord | undefined {
    return this.read().projects[this.root];
  }

  isTrusted(): boolean {
    return this.record()?.trusted === true;
  }

  trust(): void {
    this.update((r) => {
      r.trusted = true;
    });
  }

  untrust(): void {
    this.update((r) => {
      r.trusted = false;
      r.grants = [];
    });
  }

  grants(): string[] {
    return this.record()?.grants ?? [];
  }

  hasGrant(key: string): boolean {
    return this.grants().includes(key);
  }

  addGrant(key: string): void {
    this.update((r) => {
      if (!r.grants.includes(key)) {
        r.grants.push(key);
      }
    });
  }

  clearGrants(): void {
    this.update((r) => {
      r.grants = [];
    });
  }
}

let current: ProjectTrust | undefined;

export function projectTrust(): ProjectTrust {
  current ??= new ProjectTrust(resolveProjectRoot());
  return current;
}
