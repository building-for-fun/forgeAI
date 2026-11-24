import { loadSettings } from "../settings";

export type Theme = {
  background: string;
  panel: string;
  menu: string;
  foreground: string;
  muted: string;
  accent: string;
  highlight: string;
  selected: string;
  selectedText: string;
  warning: string;
  success: string;
  error: string;
};

export const THEMES: Record<string, Theme> = {
  forest: {
    background: "#101a16",
    panel: "#23372d",
    menu: "#24392f",
    foreground: "#d4dcc9",
    muted: "#84978b",
    accent: "#d98db1",
    highlight: "#c7d1a9",
    selected: "#2cc9aa",
    selectedText: "#09241d",
    warning: "#e7bd7a",
    success: "#86c7a6",
    error: "#ec9c9c",
  },
  midnight: {
    background: "#11131c",
    panel: "#232842",
    menu: "#262b47",
    foreground: "#c8d0f0",
    muted: "#7a82a8",
    accent: "#bb9af7",
    highlight: "#7dcfff",
    selected: "#7aa2f7",
    selectedText: "#10142a",
    warning: "#e0af68",
    success: "#9ece6a",
    error: "#f7768e",
  },
  light: {
    background: "#f6f4ee",
    panel: "#e4e0d2",
    menu: "#dedacb",
    foreground: "#2b2b2b",
    muted: "#6b6b66",
    accent: "#a03d73",
    highlight: "#1f6f5f",
    selected: "#1f8f7a",
    selectedText: "#ffffff",
    warning: "#9a6a00",
    success: "#2a7a4b",
    error: "#b3261e",
  },
};

export const DEFAULT_THEME = "forest";

export function resolveThemeName(name: string | undefined): string {
  return name && name in THEMES ? name : DEFAULT_THEME;
}

export const themeName = resolveThemeName(
  process.env.FORGE_THEME ?? loadSettings().theme
);

// Chosen once at startup; /theme saves the choice for the next launch.
export const theme: Theme = THEMES[themeName];
