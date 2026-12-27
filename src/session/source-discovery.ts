import { assessEvidence, type EvidenceAssessment } from "./evidence-assessment";
import type { OpenIndex } from "./lexical-index";
import type { ToolResult } from "../tools/types";
import type { ToolEvidence } from "./evidence";
import { rankCorpusEvidence, rankSemanticEvidence, terms } from "./relevance";
import { SEMANTIC_MAX_CHUNKS, type SemanticOptions, type SemanticTrace } from "./semantic";
import { guardedRrf, weakLexicalCoverage, type FusionTrace } from "./rank-fusion";
import { decomposeQuery, type DiscoveryOptions } from "./query-decomposition";

const MAX_READS = 8;
const MAX_EXPANDED_READS = 24;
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
  fusion?: FusionTrace;
  assessment?: EvidenceAssessment;
  decomposition?: {
    method: "query-decomposition-v1";
    facetBudgetChars: number;
    semanticDeferred: boolean;
    semanticBudgetChunks?: number;
    facets: { query: string; status: "selected" | "no-match"; path?: string;
      retrieval: "lexical" | "semantic" | "fusion" | "none"; semantic?: SemanticTrace; fusion?: FusionTrace; assessment?: EvidenceAssessment;
      ranges: {startLine:number;endLine:number;score:number;matchedTerms:number}[]; ranking: ReturnType<typeof rankCorpusEvidence>["ranking"] }[];
  };
  expansion?: {
    method: "coverage-gated-v1"; initialReadLimit: number; maxReadLimit: number;
    triggered: boolean; reason: "within-initial-budget" | "weak-coverage" | "adequate-coverage" | "no-query-terms";
    queryTerms: number; initialBestCoverage: number | null; additionalReads: number; unreadCandidates: number;
  };
  selected: { path: string; matchedTerms: number; score: number }[];
};
type Source = { path: string; evidence: ToolEvidence; matchedTerms: number; score: number };
type PassageMap = WeakMap<Source, readonly string[]>;
const words = (value: string) => value.toLowerCase().match(/[a-z0-9]+/g) ?? [];
function eligible(path: string): boolean {
  const parts = path.split(/[/\\]/);
  return parts.every(part => !!part && !part.startsWith(".") && !/^(?:node_modules|dist|build|coverage)$/i.test(part)) &&
    /^[A-Za-z0-9_][A-Za-z0-9_./ -]*\.(?:md|markdown|txt|org|rst)$/i.test(path) &&
    !/^(?:agents|claude|skill|copilot-instructions|credentials|secrets?)\./i.test(parts.at(-1) ?? "");
}

function rankLexical(documents: {path:string;message:string}[], query: string, redact: (text:string)=>string,
  perSourceChars:number, cache:OpenIndex, trace:DiscoveryTrace, priority:(path:string)=>number, passages?: PassageMap) {
  const corpus = rankCorpusEvidence(documents.map(doc => doc.message), query, perSourceChars, cache.index, !!passages);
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
    const source = { path: document.path, evidence, matchedTerms: best.matchedTerms, score: best.score };
    passages?.set(source,ranked.passages??[]);
    matches.push(source);
  }
  // Coverage first, then comparable corpus scores. Path priority is only a tie-breaker.
  const bestCoverage = Math.max(0, ...matches.map(match => match.matchedTerms));
  const sources = matches.filter(match => match.matchedTerms >= Math.min(2, bestCoverage)).sort((a,b) => b.matchedTerms-a.matchedTerms || b.score-a.score ||
    priority(b.path)-priority(a.path) || a.path.localeCompare(b.path)).slice(0, MAX_SELECTED);
  return { sources, matches, ranking:corpus.ranking };
}

function skippedSemantic(semantic: SemanticOptions): SemanticTrace {
  return { method: "cosine-fallback-v1", status: "skipped-lexical",
    candidateChunks: 0, embeddedChunks: 0, minScore: semantic.minScore, capped: false,
    ...(semantic.model ? { model: semantic.model } : {}) };
}

async function rankSemantic(documents: {path:string;message:string}[], query: string,
  redact: (text:string)=>string, budget:number, semantic:SemanticOptions, passages?: PassageMap) {
  const ranked = await rankSemanticEvidence(documents.map(doc => doc.message), query, budget, semantic, !!passages);
  if (ranked.trace.topCandidates) {
    ranked.trace.topCandidates = ranked.trace.topCandidates.map(candidate => ({ ...candidate,
      sourcePath: redact(documents[candidate.documentIndex].path).slice(0,300),
    }));
  }
  const sources: Source[] = [];
  for (const [i,result] of ranked.results.entries()) {
    if (result.message === undefined || !result.trace.selected.length) continue;
    const document = documents[i];
    const source: Source = {path:document.path,matchedTerms:0,score:Math.max(...result.trace.selected.map(chunk=>chunk.score)),
      evidence:{status:"success",message:result.message,evidence:{
        sourceChars:document.message.length,includedChars:result.message.length,truncated:true,
        representation:"ranked-excerpts",sourcePath:redact(document.path).slice(0,300),relevance:result.trace,
      }}};
    passages?.set(source,result.passages??[]);
    sources.push(source);
  }
  return {sources:sources.sort((a,b)=>b.score-a.score || a.path.localeCompare(b.path)).slice(0,MAX_SELECTED),trace:ranked.trace};
}

function weakSources(sources: Source[]): boolean {
  const best = sources[0];
  return !!best && weakLexicalCoverage(best.matchedTerms,best.evidence.evidence.relevance?.queryTermCount ?? 0);
}
function fuseSources(lexical:Source[], semantic:Source[], semanticTrace:SemanticTrace, redact:(text:string)=>string) {
  const ranked = guardedRrf(lexical,semantic);
  const best=lexical[0];
  const fusion: FusionTrace = {
    method:"guarded-rrf-v1", status:semanticTrace.status==="failed"?"failed":ranked.length?"matched":"no-match",
    lexicalCoverage:best.matchedTerms,queryTerms:best.evidence.evidence.relevance?.queryTermCount??0,
    candidates:ranked.map(({source,lexicalRank,semanticRank,rrfScore})=>({path:redact(source.path).slice(0,300),lexicalRank,semanticRank,rrfScore:Math.round(rrfScore*1e6)/1e6})),
  };
  return {sources:ranked.map(r=>r.source),fusion};
}

export async function discoverSources(
  query: string, execute: Execute, redact: (text: string) => string, perSourceChars: number, cache: OpenIndex = { mode: "disabled" }, semantic?: SemanticOptions, options?: DiscoveryOptions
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
  const pathTerms = new Set(words(query));
  const priority = (path: string) => words(path).filter(term => pathTerms.has(term)).length * 10 +
    (/^(?:docs|documentation)\//i.test(path) ? 3 : !path.includes("/") ? 2 : 0);
  candidates.sort((a,b) => priority(b)-priority(a) || a.localeCompare(b));
  const documents: { path: string; message: string }[] = [];
  const readCandidates = async (paths: string[]): Promise<boolean> => {
    for (const path of paths) {
      trace.attemptedReads++;
      const result = await execute("read_file", { path, maxBytes: DISCOVERY_MAX_BYTES });
      if (result.status === "rejected") return false;
      if (result.status !== "success") continue;
      trace.successfulReads++;
      documents.push({ path, message: redact(result.message.split("\n[hook]")[0]) });
    }
    return true;
  };
  if (!await readCandidates(candidates.slice(0, MAX_READS))) return fail("Source discovery stopped because a read was rejected.");

  const safeQuery = redact(query);
  // A fixed alphabetical prefix can omit the right document as a repository grows.
  // Expand once, only if a bounded scan left candidates unread and the best
  // retained lexical passage has weak exact-term coverage (at least 60%\n  // of distinct terms, and at least two when possible, are needed to stop). No new permissions,
  // model calls, embeddings, or persistent index writes in this preview.
  if (options?.expand) {
    const queryTerms = new Set(terms(safeQuery)).size;
    const more = candidates.length > MAX_READS;
    const preview = more && queryTerms > 0
      ? rankCorpusEvidence(documents.map(doc=>doc.message),safeQuery,perSourceChars)
      : undefined;
    const best = preview ? Math.max(0,...preview.results.flatMap(r=>r.trace.selected.map(c=>c.matchedTerms))) : null;
    const reason = !more ? "within-initial-budget" : !queryTerms ? "no-query-terms"
      : (best ?? 0) < Math.max(Math.min(2,queryTerms),Math.ceil(queryTerms * 0.6)) ? "weak-coverage" : "adequate-coverage";
    const triggered = reason === "weak-coverage";
    trace.expansion = {method:"coverage-gated-v1",initialReadLimit:MAX_READS,maxReadLimit:MAX_EXPANDED_READS,
      triggered,reason,queryTerms,initialBestCoverage:best,additionalReads:0,unreadCandidates:candidates.length-trace.attemptedReads};
    if (triggered) {
      const before = trace.attemptedReads;
      const ok = await readCandidates(candidates.slice(MAX_READS,MAX_EXPANDED_READS));
      trace.expansion.additionalReads = trace.attemptedReads-before;
      trace.expansion.unreadCandidates = candidates.length-trace.attemptedReads;
      if (!ok) return fail("Source discovery stopped because a read was rejected.");
    }
  }
  // Each facet ranks the same authorized, redacted scan. The total character
  // budget across the two selected pieces never exceeds one original source.
  const passages = options?.assessment ? new WeakMap<Source,readonly string[]>() : undefined;
  const assessment = (q:string, lexical:Source[], selected:Source[]) => {
    if (!passages) return undefined;
    const candidates = (sources:Source[]) => sources.map(source=>({path:redact(source.path).slice(0,300),passages:passages.get(source)??[]}));
    return assessEvidence(q,candidates(lexical),candidates(selected));
  };
  const fusionEnabled = options?.fusion === true && semantic?.grounding === true;
  const recoveryEnabled = fusionEnabled && options?.recovery === true;
  const facets = options?.decompose && perSourceChars >= 600 ? decomposeQuery(safeQuery,recoveryEnabled) : undefined;
  if (facets) {
    const facetBudget = Math.floor((perSourceChars-2)/facets.length);
    trace.decomposition = {method:"query-decomposition-v1",facetBudgetChars:facetBudget,semanticDeferred:false,facets:[]};
    const selectedByPath = new Map<string,Source>();
    const matched = new Set<string>();
    const plans = facets.map(facet => {
      const facetTerms = new Set(words(facet));
      const ranked = rankLexical(documents,facet,redact,facetBudget,cache,trace,
        path=>words(path).filter(term=>facetTerms.has(term)).length*10 + (/^(?:docs|documentation)\//i.test(path)?3:!path.includes("/")?2:0),passages);
      trace.ranking.documents = documents.length;
      trace.ranking.chunks += ranked.ranking.chunks;
      trace.ranking.matchedChunks += ranked.ranking.matchedChunks;
      ranked.matches.forEach(match=>matched.add(match.path));
      return {facet,ranked,weak:fusionEnabled && weakSources(ranked.sources)};
    });
    const misses = plans.filter(plan=>!plan.ranked.sources.length || plan.weak).length;
    const semanticBudget = semantic && misses ? Math.floor(SEMANTIC_MAX_CHUNKS / misses) : 0;
    if (semantic) trace.decomposition.semanticBudgetChunks = semanticBudget;
    const deadline = performance.now() + (semantic?.timeoutMs ?? 0);
    for (const {facet,ranked,weak} of plans) {
      let best: Source | undefined = ranked.sources[0];
      let semanticTrace: SemanticTrace | undefined;
      let fusionTrace: FusionTrace | undefined;
      if (semantic && best && !weak) semanticTrace = skippedSemantic(semantic);
      else if (semantic) {
        semantic.signal?.throwIfAborted();
        const remaining = Math.floor(deadline - performance.now());
        if (remaining <= 0) {
          trace.decomposition.semanticDeferred = true;
          semanticTrace = {...skippedSemantic(semantic),status:"failed"};
          if (weak) {fusionTrace = fuseSources(ranked.sources,[],semanticTrace,redact).fusion;best=undefined;}
        } else {
          const fallback = await rankSemantic(documents,facet,redact,facetBudget,{...semantic,timeoutMs:remaining,maxChunks:semanticBudget,anchorRecovery:recoveryEnabled && weak},passages);
          semanticTrace = fallback.trace;
          if (weak) {
            const fused=fuseSources(ranked.sources,fallback.sources,semanticTrace,redact);
            fusionTrace=fused.fusion;
            best=fused.sources[0];
          } else best = fallback.sources[0];
          if (best) matched.add(best.path);
        }
      }
      const assessed = assessment(facet,ranked.sources,best?[best]:[]);
      trace.decomposition.facets.push({query:facet,status:best?"selected":"no-match",
        retrieval:best?(fusionTrace?"fusion":semanticTrace?.status==="matched"?"semantic":"lexical"):"none",
        ...(assessed?{assessment:assessed}:{}),
        ...(fusionTrace?{fusion:fusionTrace}:{}),
        ...(semanticTrace?{semantic:semanticTrace}:{}),
        ...(best?{path:redact(best.path)}:{}),ranges:best?.evidence.evidence.relevance?.selected.map(({startLine,endLine,score,matchedTerms})=>({startLine,endLine,score,matchedTerms}))??[],
        ranking:ranked.ranking});
      if (!best) continue;
      const previous = selectedByPath.get(best.path);
      if (!previous) selectedByPath.set(best.path,best);
      else {
        const first = previous.evidence.message, second = best.evidence.message;
        const message = first===second?first:first+"\n\n"+second;
        // Facet scores are not comparable. Preserve them separately in the
        // facet trace; retain source citations and never mislabel merged scores.
        const { relevance: _relevance, ...metadata } = previous.evidence.evidence;
        selectedByPath.set(best.path,{...previous,evidence:{status:"success",message,
          evidence:{...metadata,includedChars:message.length}}});
      }
    }
    trace.matchedFiles = matched.size;
    const sources = [...selectedByPath.values()];
    // Scores in this legacy summary refer to the first selected facet for each path.
    trace.selected = sources.map(({path,matchedTerms,score})=>({path:redact(path),matchedTerms,score}));
    return sources.length ? {sources,trace} : fail("No relevant local documentation was found in the bounded scan for either query facet. Specify a source file or refine your question." +
      (trace.decomposition.facets.some(f=>f.semantic?.status==="failed") ? " Local embedding fallback was unavailable for at least one facet." : ""));
  }
  const lexical = rankLexical(documents,safeQuery,redact,perSourceChars,cache,trace,priority,passages);
  trace.ranking = lexical.ranking;
  trace.matchedFiles = lexical.matches.length;
  let sources = lexical.sources;
  const weak = fusionEnabled && weakSources(sources);
  if (semantic && sources.length && !weak) {
    trace.semantic = skippedSemantic(semantic);
  } else if (semantic) {
    const ranked = await rankSemantic(documents,safeQuery,redact,perSourceChars,{...semantic,anchorRecovery:recoveryEnabled && weak},passages);
    trace.semantic = ranked.trace;
    if (weak) {
      const fused=fuseSources(sources,ranked.sources,ranked.trace,redact);
      trace.fusion=fused.fusion;
      sources=fused.sources;
    } else sources = ranked.sources;
  }
  const assessed = assessment(safeQuery,lexical.sources,sources);
  if (assessed) trace.assessment = assessed;
  trace.selected = sources.map(({path, matchedTerms, score}) => ({path: redact(path), matchedTerms, score}));
  return sources.length ? { sources, trace } : fail("No relevant local documentation was found in the bounded scan. Specify a source file or refine your question." +
    (trace.semantic?.status === "failed" ? " Local embedding fallback was unavailable; check your Ollama model and configuration." : ""));
}



