import { searchFilesTool } from "./search-files";

const IDENTIFIER = /[A-Za-z_$][\w$]*/g;
const MAX_NAMES = 3;
const MAX_LINES = 5;

// camelCase, PascalCase or snake_case names; plain words ("return") are too common.
function looksLikeName(word: string): boolean {
  return word.length >= 4 && /[A-Z_]/.test(word.slice(1));
}

/** Names an edit removed from the file: in oldText, not in newText or the result. */
export function removedNames(
  edits: { oldText: string; newText: string }[],
  updated: string
): string[] {
  const names = new Set<string>();

  for (const { oldText, newText } of edits) {
    const kept = new Set(newText.match(IDENTIFIER) ?? []);

    for (const word of oldText.match(IDENTIFIER) ?? []) {
      if (looksLikeName(word) && !kept.has(word)) {
        names.add(word);
      }
    }
  }

  return [...names]
    .filter((word) => !new RegExp(`(?<![\\w$])${word.replace(/\$/g, "\\$")}(?![\\w$])`).test(updated))
    .slice(0, MAX_NAMES);
}

/**
 * After an edit, point out other places that still use a name it removed,
 * so a rename that missed an import or call site is caught immediately.
 */
export async function staleReferenceNote(names: string[]): Promise<string> {
  const notes: string[] = [];

  for (const name of names) {
    try {
      const word = new RegExp(`(?<![\\w$])${name.replace(/\$/g, "\\$")}(?![\\w$])`);
      const lines = (await searchFilesTool(name))
        .split("\n")
        .filter((line) => word.test(line))
        .slice(0, MAX_LINES);

      if (lines.length) {
        notes.push(`"${name}" is still used elsewhere:\n${lines.join("\n")}`);
      }
    } catch {
      // The note is advisory; never fail the edit because of it.
    }
  }

  return notes.length
    ? `\nNote: if this was a rename, update the remaining references.\n${notes.join("\n")}`
    : "";
}
