import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { forgeHome } from "./permissions/trust";

export type Settings = {
  model?: string;
  planModel?: string;
  buildModel?: string;
  theme?: string;
  visionModel?: string;
};

const file = () => join(forgeHome(), "settings.json");

export function loadSettings(): Settings {
  try {
    if (existsSync(file())) {
      return JSON.parse(readFileSync(file(), "utf8")) as Settings;
    }
  } catch {
    // Ignore a corrupt settings file.
  }

  return {};
}

export function saveSettings(settings: Settings): void {
  mkdirSync(forgeHome(), { recursive: true });
  writeFileSync(file(), JSON.stringify(settings, null, 2));
}
