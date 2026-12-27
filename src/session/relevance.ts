import type { LexicalIndex, IndexedChunk } from "./lexical-index";
import type { OpenEmbeddingIndex } from "./embedding-index";
import { retrievalConcepts, recoveryConcepts, hasConceptSupport, MIN_QUERY_CONCEPTS } from "./retrieval-concepts";
import { cosine, unitVectors, SEMANTIC_BATCH, SEMANTIC_MAX_CHUNKS, type SemanticOptions, type SemanticTrace, type SemanticCandidate } from "./semantic";

/** Lightweight local ranking of already-authorized, redacted source text. */
export type RelevanceTrace = {
  method: "bm25-heading-v1" | "bm25-corpus-v1" | "cosine-fallback-v1";
  queryTermCount: number;
  candidateChunks: number;
  matchedChunks: number;
  scannedChars: number;
  scanTruncated: boolean;
  ignoredPromptExamples?: number;
  indexStatus?: "hit" | "stored" | "not-stored";
  selected: { startLine: number; endLine: number; score: number; matchedTerms: number }[];
  fallback?: "no-query-terms" | "no-lexical-match" | "no-semantic-match" | "budget-too-small";
};

type Chunk = { text: string; searchText: string; heading: string; startLine: number; endLine: number };
const MAX_SCAN_CHARS = 500_000;
const STOP = new Set("a an the of in on at to for with and or but is are was were be been being do does did how what where when why who which can could would should will about from by this that these those me please explain tell answer using according say says".split(" "));

export function terms(text: string): string[] {
  return (text.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
    .filter(word => word.length > 1 && !STOP.has(word));
}

/** A sample question in a CLI invocation is not documentation of its answer.
 * Keep the original excerpt verbatim, but remove quoted question arguments
 * from the search representation. Leave ordinary shell examples and prose intact.
 */
function maskPromptExamples(text: string): { text: string; count: number } {
  let count = 0;
  const masked = text.replace(/(^|[\s\x60])(-p|--print)(?:[ \t]+|=)(?:"[^"\n]*\?[^"\n]*"|'[^'\n]*\?[^'\n]*')/g,
    (match, prefix: string, flag: string) => {
      count++;
      const retained = prefix + flag;
      return retained + " ".repeat(match.length - retained.length);
    });
  return { text: masked, count };
}

function frequencies(words: string[]): Map<string, number> {
  const result = new Map<string, number>();
  for (const word of words) result.set(word, (result.get(word) ?? 0) + 1);
  return result;
}

/** Break on Markdown headings and bounded line groups; retain original line
 * locations and the heading path. Fences do not create false headings.
 * Exceptionally long lines may span several chunks sharing a source line.
 */
function chunkDocument(text: string, searchText: string, limit: number): Chunk[] {
  const result: Chunk[] = [];
  const headings: string[] = [];
  let lines: string[] = [];
  let searchLines: string[] = [];
  const maskedLines = searchText.split("\n");
  let length = 0;
  let start = 0;
  let end = 0;
  let fence: string | undefined;
  const flush = () => {
    if (lines.some(line => line.trim())) result.push({
      text: lines.join("\n"), searchText: searchLines.join("\n"), heading: headings.filter(Boolean).join(" > "),
      startLine: start, endLine: end,
    });
    lines = [];
    searchLines = [];
    length = 0;
  };
  const append = (part: string, searchable: string, line: number) => {
    if (lines.length && length + part.length + 1 > limit) flush();
    if (!lines.length) start = line;
    lines.push(part);
    searchLines.push(searchable);
    length += part.length + (lines.length > 1 ? 1 : 0);
    end = line;
  };

  for (const [index, line] of text.split("\n").entries()) {
    const marker = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    const heading = !fence && !marker ? /^(#{1,6})\s+(.+)$/.exec(line) : null;
    if (heading) {
      flush();
      headings.length = heading[1].length;
      headings[heading[1].length - 1] = heading[2].slice(0, 160);
    }
    if (marker) {
      if (!fence) fence = marker;
      else if (marker[0] === fence[0] && marker.length >= fence.length && /^\s*(?:`+|~+)\s*$/.test(line)) fence = undefined;
    }
    if (!line.trim() && length >= Math.floor(limit * 0.65)) flush();
    if (line.length <= limit) append(line, maskedLines[index], index + 1);
    else {
      flush();
      for (let offset = 0; offset < line.length; offset += limit) {
        append(line.slice(offset, offset + limit), maskedLines[index].slice(offset, offset + limit), index + 1);
        flush();
      }
    }
  }
  flush();
  return result;
}

type PreparedChunk = { chunk: Chunk; index: number; freq: Map<string, number>; heading: Set<string>; length: number };
type ScoredChunk = PreparedChunk & { score: number; matchedTerms: number };

function corpusStatistics(documents: readonly PreparedChunk[], queryTerms: readonly string[]) {
  const avg = Math.max(1, documents.reduce((sum, doc) => sum + doc.length, 0) / Math.max(1, documents.length));
  const df = new Map(queryTerms.map(term => [term, documents.reduce((n, doc) =>
    n + (doc.freq.has(term) || doc.heading.has(term) ? 1 : 0), 0)]));
  return { avg, df, count: documents.length };
}

function scoreChunks(documents: readonly PreparedChunk[], queryTerms: readonly string[], stats: ReturnType<typeof corpusStatistics>): ScoredChunk[] {
  const { avg, df, count } = stats;
  const k1 = 1.2, b = 0.75;
  return documents.map(doc => {
    let score = 0, matchedTerms = 0;
    for (const term of queryTerms) {
      const tf = doc.freq.get(term) ?? 0;
      const headingMatch = doc.heading.has(term);
      if (!tf && !headingMatch) continue;
      matchedTerms++;
      const n = df.get(term) ?? 0;
      const idf = Math.log(1 + (count - n + 0.5) / (n + 0.5));
      score += idf * (tf * (k1 + 1) / (tf + k1 * (1 - b + b * doc.length / avg)) +
        (headingMatch ? 0.65 : 0));
    }
    return { ...doc, score, matchedTerms };
  }).filter(doc => doc.matchedTerms > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index);
}

function prepareSource(text: string, queryTerms: readonly string[], budget: number, index: LexicalIndex | undefined, method: RelevanceTrace["method"]) {
  // Bounds the amount of text the ranker tokenizes. This is not a file-read limit.
  const scanned = text.slice(0, MAX_SCAN_CHARS);
  const masked = maskPromptExamples(scanned);
  const chunkLimit = Math.max(120, Math.min(800, Math.floor(budget * 0.6)));
  const chunks = chunkDocument(scanned, masked.text, chunkLimit);
  const trace: RelevanceTrace = {
    method, queryTermCount: queryTerms.length, candidateChunks: chunks.length,
    matchedChunks: 0, ...(masked.count ? { ignoredPromptExamples: masked.count } : {}), scannedChars: scanned.length, scanTruncated: scanned.length < text.length, selected: [],
  };
  if (!queryTerms.length) return { trace, documents: [] as PreparedChunk[] };

  let indexed: IndexedChunk[] | undefined = index?.get(scanned, chunkLimit, chunks.length);
  if (indexed) trace.indexStatus = "hit";
  else {
    const key = (term: string) => index ? index.key(term) : term;
    indexed = chunks.map((chunk): IndexedChunk => {
      const body = terms(chunk.searchText);
      return { length: body.length, freq: [...frequencies(body)].map(([term, count]): [string, number] => [key(term), count]),
        heading: [...new Set(terms(maskPromptExamples(chunk.heading).text).map(key))] };
    });
    if (index) trace.indexStatus = index.put(scanned, chunkLimit, indexed) ? "stored" : "not-stored";
  }
  const documents: PreparedChunk[] = chunks.map((chunk, i) => ({
    chunk, index: i, freq: new Map(indexed![i].freq), heading: new Set(indexed![i].heading), length: indexed![i].length,
  }));
  return { trace, documents };
}

export type RankedEvidence = { message?: string; trace: RelevanceTrace; passages?: readonly string[] };
function selectExcerpts(ranked: ScoredChunk[], trace: RelevanceTrace, budget: number, capturePassages = false): RankedEvidence {
  if (!trace.queryTermCount) return { trace: { ...trace, fallback: "no-query-terms" } };
  trace.matchedChunks = ranked.length;
  if (!ranked.length) return { trace: { ...trace, fallback: trace.method === "cosine-fallback-v1" ? "no-semantic-match" : "no-lexical-match" } };

  const header = "[Ranked source excerpts; not exhaustive. Cite source line ranges. Unselected text is unknown." +
    (trace.scanTruncated ? " Ranking scanned only a bounded prefix." : "") + "]\n";
  const selected: typeof ranked = [];
  const render = (doc: typeof ranked[number]) => {
    const c = doc.chunk;
    return "[Lines " + c.startLine + "-" + c.endLine +
      (c.heading ? "; heading: " + c.heading.slice(-160) : "") + "]\n" + c.text;
  };
  let used = header.length;
  for (const doc of ranked) {
    const size = render(doc).length + (selected.length ? 2 : 0);
    if (used + size > budget) continue;
    selected.push(doc);
    used += size;
    // Keep trace overhead bounded even when the source consists of many tiny chunks.
    if (selected.length === 12) break;
  }
  if (!selected.length) return { trace: { ...trace, fallback: "budget-too-small" } };

  // Present in source order for coherent reading, while exposing ranking scores.
  selected.sort((a, b) => a.index - b.index);
  trace.selected = selected.map(doc => ({
    startLine: doc.chunk.startLine, endLine: doc.chunk.endLine,
    score: Math.round(doc.score * 1000) / 1000, matchedTerms: doc.matchedTerms,
  }));
  return { message: header + selected.map(render).join("\n\n"), trace, ...(capturePassages ? { passages: selected.map(doc => doc.chunk.searchText) } : {}) };
}

function queryKeys(query: string, index?: LexicalIndex): string[] {
  return [...new Set(terms(query))].slice(0, 64).map(term => index ? index.key(term) : term);
}

export function rankSourceEvidence(text: string, query: string, maxChars: number, index?: LexicalIndex): RankedEvidence {
  const budget = Math.max(0, Math.floor(maxChars));
  const keys = queryKeys(query, index);
  const source = prepareSource(text, keys, budget, index, "bm25-heading-v1");
  return selectExcerpts(scoreChunks(source.documents, keys, corpusStatistics(source.documents, keys)), source.trace, budget);
}

/** Rank only the currently authorized, redacted candidate documents. The
 * shared document frequency refers to chunks, not file count; no cached
 * source text, outside files or previous candidate sets contribute.
 */
export function rankCorpusEvidence(texts: readonly string[], query: string, maxChars: number, index?: LexicalIndex, capturePassages = false): {
  results: RankedEvidence[];
  ranking: { method: "bm25-corpus-v1"; documents: number; chunks: number; matchedChunks: number };
} {
  const budget = Math.max(0, Math.floor(maxChars));
  const keys = queryKeys(query, index);
  const sources = texts.map(text => prepareSource(text, keys, budget, index, "bm25-corpus-v1"));
  const all = sources.flatMap(source => source.documents);
  const stats = corpusStatistics(all, keys);
  const results = sources.map(source => selectExcerpts(scoreChunks(source.documents, keys, stats), source.trace, budget, capturePassages));
  return { results, ranking: {
    method: "bm25-corpus-v1", documents: texts.length, chunks: all.length,
    matchedChunks: results.reduce((sum, result) => sum + result.trace.matchedChunks, 0),
  } };
}


/** Fallback only: reuse the lexical chunk boundaries, mask prompt examples,
 * and retain original authorized source lines. Round-robin sampling gives
 * each scanned document a share of the bounded embedding work. */
export async function rankSemanticEvidence(
  texts: readonly string[], query: string, maxChars: number, options: SemanticOptions, capturePassages = false
): Promise<{ results: RankedEvidence[]; trace: SemanticTrace }> {
  const budget = Math.max(0, Math.floor(maxChars));
  const queryTerms = queryKeys(query);
  const trace: SemanticTrace = { method: "cosine-fallback-v1", status: "no-candidates",
    candidateChunks: 0, embeddedChunks: 0, minScore: options.minScore, capped: false, ...(options.model ? { model: options.model } : {}) };
  const documents = texts.map(text => {
    const scanned = text.slice(0, MAX_SCAN_CHARS);
    const masked = maskPromptExamples(scanned);
    const chunks = chunkDocument(scanned, masked.text, Math.max(120, Math.min(800, Math.floor(budget * 0.6))));
    const relevance: RelevanceTrace = { method: "cosine-fallback-v1", queryTermCount: queryTerms.length,
      candidateChunks: chunks.length, matchedChunks: 0, scannedChars: scanned.length,
      scanTruncated: scanned.length < text.length, selected: [] };
    return { chunks, relevance, scored: [] as ScoredChunk[] };
  });
  const concepts = options.grounding ? retrievalConcepts(query) : [];
  // One concept alone is insufficient. For weak lexical hits only, allow
  // an experimental second independent signal: a non-concept literal anchor.
  const recovery = options.grounding && options.anchorRecovery && concepts.length < MIN_QUERY_CONCEPTS;
  const recoveryRequired = recovery ? recoveryConcepts(query) : [];
  const genericAnchors = new Set("must need needs needed require requires required someone anyone give given get gets use uses used using make makes made take takes provide provides provided please".split(" "));
  const anchors = recoveryRequired.length === 1 ? queryTerms.filter(term =>
    term.length >= 4 && !genericAnchors.has(term) && !recoveryConcepts(term).length) : [];
  if (options.grounding) trace.grounding = {
    method: "concept-support-v1", status: concepts.length < MIN_QUERY_CONCEPTS ? "insufficient-query-concepts" : "no-supported-chunks",
    requiredConcepts: concepts, eligibleChunks: 0, rejectedChunks: 0,
    ...(recovery ? { recovery:{method:"single-concept-anchor-v1",requiredConcepts:recoveryRequired,queryAnchors:anchors.length,eligibleChunks:0} } : {}),
  };
  const cap = Math.max(1, Math.min(SEMANTIC_MAX_CHUNKS, Math.floor(options.maxChunks ?? SEMANTIC_MAX_CHUNKS)));
  let eligibleChunks = 0;
  const candidates: { document: number; index: number; chunk: Chunk; input: string }[] = [];
  for (let index = 0; documents.some(doc => index < doc.chunks.length); index++) {
    for (const [document, doc] of documents.entries()) {
      const chunk = doc.chunks[index];
      if (!chunk || !terms(chunk.searchText).length) continue;
      trace.candidateChunks++;
      // Support must come from the same masked chunk, not an unrelated heading
      // or another passage in the same file. Do not send unsupported chunks.
      const standardSupport = !trace.grounding || hasConceptSupport(concepts, chunk.searchText);
      const recovered = !standardSupport && anchors.length > 0 &&
        recoveryRequired.every(concept=>recoveryConcepts(chunk.searchText).includes(concept)) &&
        anchors.some(anchor=>terms(chunk.searchText).includes(anchor));
      if (recovered && trace.grounding?.recovery) trace.grounding.recovery.eligibleChunks++;
      if (trace.grounding && !standardSupport && !recovered) {
        trace.grounding.rejectedChunks++;
        continue;
      }
      eligibleChunks++;
      if (trace.grounding) trace.grounding.eligibleChunks++;
      if (candidates.length < cap) candidates.push({ document, index, chunk,
        input: (maskPromptExamples(chunk.heading).text + "\n" + chunk.searchText).trim() });
    }
  }
  trace.capped = eligibleChunks > candidates.length;
  if (trace.grounding && eligibleChunks) trace.grounding.status = "applied";
  if (!queryTerms.length || !candidates.length) return { results: [], trace };
  const scores: SemanticCandidate[] = [];
  const deadline = AbortSignal.timeout(options.timeoutMs);
  const abort = options.signal ? AbortSignal.any([options.signal, deadline]) : deadline;
  let opened: OpenEmbeddingIndex | undefined;
  try {
    abort.throwIfAborted();
    if (options.openCache) {
      try { opened = await options.openCache(abort); } catch { opened = { mode:"unavailable" }; }
      trace.cache = { mode: opened.mode, hits:0, misses:0, stored:0, notStored:0 };
    }
    abort.throwIfAborted();
    const [question] = unitVectors(await options.embed([query.slice(0, 1024)], abort, "query"), 1);
    for (let start = 0; start < candidates.length; start += SEMANTIC_BATCH) {
      abort.throwIfAborted();
      const batch = candidates.slice(start, start + SEMANTIC_BATCH);
      const rawVectors: number[][] = [];
      const missing: number[] = [];
      for (const [i,item] of batch.entries()) {
        const hit = opened?.index?.get(item.input,question.length);
        if (hit) {
          rawVectors[i] = hit;
          if (trace.cache) trace.cache.hits++;
        } else {
          missing.push(i);
          if (opened?.index && trace.cache) trace.cache.misses++;
        }
      }
      if (missing.length) {
        const raw = await options.embed(missing.map(i=>batch[i].input),abort,"document");
        const normalized = unitVectors(raw,missing.length);
        if (normalized.some(vector=>vector.length !== question.length)) throw new Error("Inconsistent embedding dimensions");
        const validated = raw as number[][];
        for (const [j,i] of missing.entries()) {
          rawVectors[i] = validated[j];
          if (opened?.index && trace.cache) {
            if (opened.index.put(batch[i].input,validated[j])) trace.cache.stored++;
            else trace.cache.notStored++;
          }
        }
        trace.embeddedChunks += missing.length;
      }
      const vectors = unitVectors(rawVectors,batch.length);
      for (const [i, item] of batch.entries()) {
        const score = cosine(question, vectors[i]);
        scores.push({ documentIndex: item.document, startLine: item.chunk.startLine, endLine: item.chunk.endLine, score });
        if (score < options.minScore) continue;
        documents[item.document].scored.push({ chunk: item.chunk, index: item.index,
          freq: new Map(), heading: new Set(), length: 0, score, matchedTerms: 0 });
      }
    }
    abort.throwIfAborted();
  } catch {
    // An incomplete or malformed embedding response must not supply evidence.
    options.signal?.throwIfAborted();
    return { results: [], trace: { ...trace, status: "failed" } };
  } finally { opened?.index?.close(); }
  // Score diagnostics use metadata only and include rejected candidates, not raw text or vectors.
  scores.sort((a,b) => b.score-a.score || a.documentIndex-b.documentIndex || a.startLine-b.startLine);
  trace.topCandidates = scores.slice(0, 5).map(candidate => ({ ...candidate, score: Math.round(candidate.score * 1e6) / 1e6 }));
  trace.bestScore = trace.topCandidates[0]?.score;
  const results = documents.map(doc => selectExcerpts(doc.scored.sort((a,b) => b.score-a.score || a.index-b.index), doc.relevance, budget, capturePassages));
  trace.status = results.some(result => result.message !== undefined) ? "matched" : "no-match";
  return { results, trace };
}



