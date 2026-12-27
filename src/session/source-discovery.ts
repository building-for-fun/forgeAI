import type { OpenIndex } from "./lexical-index";
import type { ToolResult } from "../tools/types";
import type { ToolEvidence } from "./evidence";
import { rankCorpusEvidence, rankSemanticEvidence } from "./relevance";
import type { SemanticOptions, SemanticTrace } from "./semantic";

const MAX_READS = 8;
const MAX_SELECTED = 3;
export const DISCOVERY_MAX_BYTES = 128 * 1024;
type Execute = (name: "list_files" | "read_file", args: Record<string, string | number>) => Promise<ToolResult>;
export type DiscoveryTrace = {
  method: "document-discovery-v1";
  listedFiles: number;
  eligibleFiles: number;
  listingTruncated: boolean;
  attemptedReads: number;
  successfulReads: number;
  matchedFiles: number;
  ignoredPromptExamples: number;
  ranking: ReturnType<typeof rankCorpusEvidence>["ranking"];
  index: { mode: OpenIndex["mode"]; hits: number; misses: number; stored: number; notStored: number };
  semantic?: SemanticTrace;
  selected: { path: string; matchedTerms: number; score: number }[];
};
type Source = { path: string; evidence: ToolEvidence; matchedTerms: number; score: number };
const words = (value: string) => value.toLowerCase().match(/[a-z0-9]+/g) ?? [];
function eligible(path: string): boolean {
  const parts = path.split(/[/\\]/);
  return parts.every(part => !!part && !part.startsWith(".") && !/^(?:node_modules|dist|build|coverage)$/i.test(part)) &&
    /^[A-Za-z0-9_][A-Za-z0-9_./ -]*\.(?:md|markdown|txt|org|rst)$/i.test(path) &&
    !/^(?:agents|claude|skill|copilot-instructions|credentials|secrets?)\./i.test(parts.at(-1) ?? "");
}

export async function discoverSources(
  query: string, execute: Execute, redact: (text: string) => string, perSourceChars: number, cache: OpenIndex = { mode: "disabled" }, semantic?: SemanticOptions
): Promise<{ sources: Source[]; trace: DiscoveryTrace; error?: string }> {
  const trace: DiscoveryTrace = { method: "document-discovery-v1", listedFiles: 0, eligibleFiles: 0,
    listingTruncated: false, attemptedReads: 0, successfulReads: 0, matchedFiles: 0, ignoredPromptExamples: 0, ranking: { method: "bm25-corpus-v1", documents: 0, chunks: 0, matchedChunks: 0 }, index: { mode: cache.mode, hits: 0, misses: 0, stored: 0, notStored: 0 }, selected: [] };
  const fail = (error: string) => ({ sources: [], trace, error });
  const listing = await execute("list_files", { directory: "." });
  if (listing.status !== "success") return fail("Could not list project documents.");
  let candidates: string[];
  try {
    const parsed = JSON.parse(listing.message.split("\n[hook]")[0]) as { files?: unknown; truncated?: boolean };
    if (!Array.isArray(parsed.files)) return fail("Could not interpret the project file listing.");
    trace.listedFiles = parsed.files.length;
    trace.listingTruncated = parsed.truncated === true;
    candidates = [...new Set(parsed.files.filter((p): p is string => typeof p === "string" && eligible(p)))];
  } catch { return fail("Could not interpret the project file listing."); }
  trace.eligibleFiles = candidates.length;
  const terms = new Set(words(query));
  const priority = (path: string) => words(path).filter(term => terms.has(term)).length * 10 +
    (/^(?:docs|documentation)\//i.test(path) ? 3 : !path.includes("/") ? 2 : 0);
  candidates.sort((a,b) => priority(b)-priority(a) || a.localeCompare(b));
  const documents: { path: string; message: string }[] = [];
  for (const path of candidates.slice(0, MAX_READS)) {
    trace.attemptedReads++;
    const result = await execute("read_file", { path, maxBytes: DISCOVERY_MAX_BYTES });
    if (result.status === "rejected") return fail("Source discovery stopped because a read was rejected.");
    if (result.status !== "success") continue;
    trace.successfulReads++;
    documents.push({ path, message: redact(result.message.split("\n[hook]")[0]) });
  }
  // Compute shared statistics only after the authorized candidate set is known.
  const corpus = rankCorpusEvidence(documents.map(doc => doc.message), redact(query), perSourceChars, cache.index);
  trace.ranking = corpus.ranking;
  const matches: Source[] = [];
  for (const [i, document] of documents.entries()) {
    const ranked = corpus.results[i];
    const indexStatus = ranked.trace.indexStatus;
    if (indexStatus === "hit") trace.index.hits++;
    else if (indexStatus) {
      trace.index.misses++;
      if (indexStatus === "stored") trace.index.stored++;
      else trace.index.notStored++;
    }
    trace.ignoredPromptExamples += ranked.trace.ignoredPromptExamples ?? 0;
    const selected = ranked.trace.selected;
    if (ranked.message === undefined || !selected.length) continue;
    const evidence: ToolEvidence = {
      status: "success", message: ranked.message,
      evidence: { sourceChars: document.message.length, includedChars: ranked.message.length,
        truncated: true, representation: "ranked-excerpts", sourcePath: redact(document.path).slice(0, 300), relevance: ranked.trace },
    };
    // Compare the strongest single chunk; tie its coverage and score together.
    const best = [...selected].sort((a,b) => b.matchedTerms-a.matchedTerms || b.score-a.score)[0];
    matches.push({ path: document.path, evidence, matchedTerms: best.matchedTerms, score: best.score });
  }
  trace.matchedFiles = matches.length;
  // Coverage first, then comparable corpus scores. Path priority is only a tie-breaker.
  const bestCoverage = Math.max(0, ...matches.map(match => match.matchedTerms));
  let sources = matches.filter(match => match.matchedTerms >= Math.min(2, bestCoverage)).sort((a,b) => b.matchedTerms-a.matchedTerms || b.score-a.score ||
    priority(b.path)-priority(a.path) || a.path.localeCompare(b.path)).slice(0, MAX_SELECTED);
  if (semantic && sources.length) {
    trace.semantic = { method: "cosine-fallback-v1", status: "skipped-lexical",
      candidateChunks: 0, embeddedChunks: 0, minScore: semantic.minScore, capped: false, ...(semantic.model ? { model: semantic.model } : {}) };
  } else if (semantic) {
    const ranked = await rankSemanticEvidence(documents.map(doc => doc.message), redact(query), perSourceChars, semantic);
    trace.semantic = ranked.trace;
    if (trace.semantic.topCandidates) {
      trace.semantic.topCandidates = trace.semantic.topCandidates.map(candidate => ({ ...candidate,
        sourcePath: redact(documents[candidate.documentIndex].path).slice(0, 300),
      }));
    }
    const semanticMatches: Source[] = [];
    for (const [i, result] of ranked.results.entries()) {
      if (result.message === undefined || !result.trace.selected.length) continue;
      const document = documents[i];
      semanticMatches.push({
        path: document.path, matchedTerms: 0, score: Math.max(...result.trace.selected.map(chunk => chunk.score)),
        evidence: { status: "success", message: result.message, evidence: {
          sourceChars: document.message.length, includedChars: result.message.length, truncated: true,
          representation: "ranked-excerpts", sourcePath: redact(document.path).slice(0, 300), relevance: result.trace,
        } },
      });
    }
    sources = semanticMatches.sort((a,b) => b.score-a.score || a.path.localeCompare(b.path)).slice(0, MAX_SELECTED);
  }
  trace.selected = sources.map(({path, matchedTerms, score}) => ({path: redact(path), matchedTerms, score}));
  return sources.length ? { sources, trace } : fail("No relevant local documentation was found in the bounded scan. Specify a source file or refine your question." +
    (trace.semantic?.status === "failed" ? " Local embedding fallback was unavailable; check your Ollama model and configuration." : ""));
}

