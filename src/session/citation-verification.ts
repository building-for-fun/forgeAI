import type { Message } from "./context";
import type { ToolEvidence } from "./evidence";

type Range = { startLine: number; endLine: number };
export type CitationVerification = {
  method: "selected-citation-ranges-v1";
  status: "references-checked" | "incomplete" | "abstention-only";
  sources: { path: string; ranges: Range[] }[];
  factualLines: number;
  abstentionLines: number;
  validCitations: number;
  invalidCitations: number;
  uncitedLines: number;
  malformedLines: number;
  providerStopped: boolean;
  semanticValidation: false;
};

// The local model may omit the L markers; both spellings carry the same bounds.
const CITATION_PATTERN = /\[([^\[\]:\r\n]+):[Ll]?(\d+)(?:-[Ll]?(\d+))?\]/g;

export const CITATION_INSTRUCTION =
  "Use one '- ' bullet per factual point, each with an inline citation [relative/path.md:3] or [relative/path.md:3-5] from the selected evidence. " +
  "For raw evidence count lines from 1; for ranked excerpts use only their displayed ranges. Do not cite clipped, unnumbered excerpts. " +
  "For details that are not established, use a separate '- Insufficient evidence: ...' bullet. " +
  "Answer only the requested details. Preserve conditions, exceptions and alternative triggers exactly as documented; distinguish each case in its own bullet. Do not count a missing-evidence statement as an answer to an explicitly supported fact. Start directly with a bullet. End after the last bullet. Do not add headings, introductions, concluding summaries, standalone citation lines, or unsupported claims. Keep each bullet and its citation on the same line. Citations are evidence coordinates, not proof of entailment.";

const validRange = ({startLine,endLine}: Range) =>
  Number.isSafeInteger(startLine) && Number.isSafeInteger(endLine) && startLine > 0 && endLine >= startLine;

/** Use only current-turn, successful read_file results retained in the actual
 * provider request. Never parse source text for purported range metadata.
 * Coordinates refer to redacted evidence, not necessarily original file offsets.
 */
function availableSources(messages: readonly Message[]) {
  const ids = new Set<string>();
  const sources = new Map<string,Range[]>();
  for (const message of messages) {
    if (message.role === "assistant") {
      for (const call of message.tool_calls ?? []) {
        if (call.type === "function" && call.function.name === "read_file") ids.add(call.id);
      }
    }
    if (message.role !== "tool" || !ids.has(message.tool_call_id)) continue;
    let parsed: Partial<ToolEvidence>;
    try { parsed = JSON.parse(String(message.content)) ?? {}; } catch { continue; }
    const e = parsed.evidence;
    if (parsed.status !== "success" || typeof parsed.message !== "string" ||
        !e || typeof e.sourcePath !== "string" || !e.sourcePath) continue;
    const ranges = sources.get(e.sourcePath) ?? [];
    sources.set(e.sourcePath, ranges);
    if (e.contextTrimmed) continue;
    let candidates: Range[] = [];
    if (e.representation === "ranked-excerpts") {
      if (Array.isArray(e.relevance?.selected)) candidates = e.relevance.selected.filter(r => r && typeof r === "object").map(({startLine,endLine}) => ({startLine,endLine}));
    } else if (e.representation === "raw" && !e.truncated && !e.range && parsed.message.length) {
      candidates = [{startLine:1,endLine:parsed.message.split("\n").length}];
    }
    for (const range of candidates.filter(validRange)) {
      if (!ranges.some(r => r.startLine === range.startLine && r.endLine === range.endLine)) ranges.push(range);
    }
  }
  return sources;
}

/** Structural citation audit, not a truth, confidence or entailment score.
 * No rereads, extra model calls, retry, or mutations of the final answer.
 */
export function verifyCitations(messages: readonly Message[], answer: string, finishReason: string | null): CitationVerification {
  const sources = availableSources(messages);
  let factualLines=0, abstentionLines=0, validCitations=0, invalidCitations=0, uncitedLines=0, malformedLines=0;
  for (const line of answer.split("\n").map(l=>l.trim()).filter(Boolean)) {
    const bullet = /^-\s+(.+)$/.exec(line);
    if (!bullet) malformedLines++;
    const text = bullet?.[1] ?? line;
    // An abstention is recognized only as the entire bullet's declared mode.
    // It is not checked for correctness and gets no factual citation credit.
    if (bullet && /^Insufficient evidence:\s+\S/i.test(text)) { abstentionLines++; continue; }
    factualLines++;
    const refs = [...text.matchAll(CITATION_PATTERN)];
    if (!refs.length) uncitedLines++;
    if (refs.length && !/[\p{L}\p{N}]/u.test(text.replace(CITATION_PATTERN, ""))) malformedLines++;
    for (const [,path,start,end] of refs) {
      const range = { startLine:Number(start), endLine:Number(end ?? start) };
      if (validRange(range) && sources.get(path)?.some(r=>r.startLine<=range.startLine && r.endLine>=range.endLine)) validCitations++;
      else invalidCitations++;
    }
  }
  const providerStopped = finishReason === "stop";
  const incomplete = !providerStopped || malformedLines > 0 || invalidCitations > 0 || uncitedLines > 0 || factualLines+abstentionLines===0;
  return {
    method:"selected-citation-ranges-v1",
    status:incomplete ? "incomplete" : factualLines===0 ? "abstention-only" : "references-checked",
    sources:[...sources].map(([path,ranges])=>({path,ranges})),
    factualLines,abstentionLines,validCitations,invalidCitations,uncitedLines,malformedLines,providerStopped,
    semanticValidation:false,
  };
}
