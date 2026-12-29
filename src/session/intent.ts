import { isDirectorySummaryRequest } from "./directory-summary";

export type TurnIntent =
  | { kind: "agent" }
  | { kind: "directory-summary" }
  | { kind: "project-question"; query: string }
  | { kind: "source-analysis"; sources: string[]; focus: "document" | "action-plan" | "checklist" }
  | { kind: "source-analysis"; sources: string[]; focus: "question"; query: string };

/** Conservative, zero-model-cost routing for complete, read-only requests.
 * Unrecognized or compound instructions stay in the ordinary agent loop.
 * Named-source requests remain explicit. Project questions can discover local docs.
 */
export function routeIntent(prompt: string, expanded = false): TurnIntent {
  let input = prompt.trim().replace(/^please\s+/i, "");
  // Strip only recognized read-only formatting instructions for classification.
  // The original user message remains in the synthesis request.
  if (expanded) input = input.replace(/\s+(?:Provide (?:three|3) bullet points with source references|Present your findings in a concise table with source references|Find the relevant project documentation and answer in under \d{1,3} words|Find supporting evidence in this repository\. If no evidence exists, say so explicitly)[.!]?$/i, "");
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
  if (expanded) questionPatterns.push(
    // Natural named-source question forms; no implicit path guessing.
    new RegExp("^using " + file + ", (?:answer: )?((?:what|how|when|where|why|which|does|is|are|can)\\b[^?\\n]+)\\?$", "i"),
  );
  if (expanded) {
    const namedRead = new RegExp("^read " + file + " and explain ((?:how|what|why|when|where|which|whether)\\b[^.!?;\\n]{1,200})[.!?]?$", "i").exec(input);
    const comparison = new RegExp("^compare " + file + " (?:with|and|to) " + file +
      "\\. Explain ((?:how|what|why|when|where|which|whether)\\b[^.!?;\\n]{1,200})[.!?]?$", "i").exec(input);
    if (namedRead || comparison) {
      const match = (namedRead ?? comparison)!;
      const query = match[match.length - 1];
      const sources = [...new Set(match.slice(1,-1).filter((p): p is string => !!p))];
      if (sources.every(safe) && !/\b(?:and|then)\s+(?:then\s+)?(?:edit|write|delete|remove|modify|create|run|execute|install|publish|commit|push)\b/i.test(query)) {
        return {kind:"source-analysis",sources,focus:"question",query};
      }
    }
  }
  if (expanded) {
    const match = new RegExp("^((?:what|which|how many)\\b[^?\\n]{1,160}?) does " + file + " (?:document|describe|list|specify|support|mention)\\?$", "i").exec(input);
    if (match) {
      const source = match[2] ?? match[3];
      if (safe(source)) return {kind:"source-analysis",sources:[source],focus:"question",query:match[1]};
    }
  }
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
  if (expanded && !/\b(?:and|then)\s+(?:then\s+)?(?:edit|write|delete|remove|modify|create|run|execute|install|publish|commit|push)\b/i.test(input)) patterns.push({
    re: new RegExp("^compare " + file + " (?:with|and|to) " + file +
      "\\. (?:Identify|Describe|Explain|List|Summari[sz]e) [^.!?;\\n]+[.!]?$", "i"),
    focus:"document",
  });
  for (const { re, focus } of patterns) {
    const match = re.exec(input);
    if (!match) continue;
    const sources = [...new Set(match.slice(1).filter((p): p is string => !!p))];
    if (sources.some(p => !safe(p))) break;
    return { kind: "source-analysis", sources, focus };
  }
  const projectQuestion = /^(?:how|what|where|why|when|which|does|is|are|can)\b[^?\n]{1,240}\?$/i.test(input)
    && /\b(?:Forge|this (?:project|repo(?:sitory)?|codebase|directory|folder)|our (?:project|repo(?:sitory)?|codebase))\b/i.test(input)
    && !/(?:https?:\/\/|\.\.\/|\b(?:then|also|and then)\b|[;\x60])/i.test(input);
  if (projectQuestion) {
    const query = input.replace(/\b(?:Forge|(?:this|our) (?:project|repo(?:sitory)?|codebase|directory|folder))\b/gi, "").replace(/\s+/g, " ").trim().replace(/\?$/, "");
    if (query) return { kind: "project-question", query };
  }
  return { kind: "agent" };
}
