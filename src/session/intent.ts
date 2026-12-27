import { isDirectorySummaryRequest } from "./directory-summary";

export type TurnIntent =
  | { kind: "agent" }
  | { kind: "directory-summary" }
  | { kind: "source-analysis"; sources: string[]; focus: "document" | "action-plan" | "checklist" }
  | { kind: "source-analysis"; sources: string[]; focus: "question"; query: string };

/** Conservative, zero-model-cost routing for complete, read-only requests.
 * Unrecognized or compound instructions stay in the ordinary agent loop.
 * Accept only explicit relative text paths; never infer a filename from a topic.
 */
export function routeIntent(prompt: string): TurnIntent {
  const input = prompt.trim().replace(/^please\s+/i, "");
  if (isDirectorySummaryRequest(input)) return { kind: "directory-summary" };
  const path = "([A-Za-z0-9_][A-Za-z0-9_./-]*\\.(?:md|markdown|txt|org|rst))";
  const file = "(?:`" + path + "`|" + path + ")";
  // A topic can be arbitrary: only the named-source question grammar is fixed.
  // No file guessing, multi-command execution or repository-wide scan.
  const safe = (p: string) => p.split("/").every(part => !!part && part !== "." && part !== ".." && !part.startsWith("."));
  const questionPatterns = [
    new RegExp("^what does " + file + " say about ([^?\\n]+)\\?$", "i"),
    new RegExp("^using " + file + ", answer: ([^?\\n]+)\\?$", "i"),
  ];
  for (const re of questionPatterns) {
    const match = re.exec(input);
    if (!match) continue;
    const source = match[1] ?? match[2];
    const query = match[3].trim();
    if (safe(source) && query) return { kind: "source-analysis", sources: [source], focus: "question", query };
  }
  const patterns: { re: RegExp; focus: "document" | "action-plan" | "checklist" }[] = [
    { re: new RegExp("^summari[sz]e (?:the contents of )?" + file + "[.!]?$", "i"), focus: "document" },
    { re: new RegExp("^compare " + file + " (?:with|and|to) " + file + "[.!]?$", "i"), focus: "document" },
    { re: new RegExp("^create an action plan based on " + file + "[.!]?$", "i"), focus: "action-plan" },
    { re: new RegExp("^read " + file + " and create an action plan using only its open checklist items[.!]?(?: Do not investigate implementation files[.!]?)?$", "i"), focus: "checklist" },
  ];
  for (const { re, focus } of patterns) {
    const match = re.exec(input);
    if (!match) continue;
    const sources = [...new Set(match.slice(1).filter((p): p is string => !!p))];
    if (sources.some(p => !safe(p))) break;
    return { kind: "source-analysis", sources, focus };
  }
  return { kind: "agent" };
}
