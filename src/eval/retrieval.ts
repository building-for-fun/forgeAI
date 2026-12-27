import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { discoverSources } from "../session/source-discovery";
import { semanticFromEnv, type SemanticOptions } from "../session/semantic";
import { discoveryOptionsFromEnv, type DiscoveryOptions } from "../session/query-decomposition";
import { documents, retrievalCases, type RetrievalCase } from "./retrieval-fixtures";

export const EVIDENCE_BUDGET = 1600;
export async function evaluateRetrieval(
  cases: readonly RetrievalCase[] = retrievalCases,
  corpus: Readonly<Record<string, string>> = documents,
  semantic?: SemanticOptions,
  options?: DiscoveryOptions,
) {
  const results = [];
  for (const task of cases) {
    const reads: string[] = [];
    const found = await discoverSources(task.query, async (name, args) => {
      if (name === "list_files") return { status: "success", message: JSON.stringify({ files: Object.keys(corpus) }) };
      const path = String(args.path);
      reads.push(path);
      if (path === task.rejectedPath) return { status: "rejected", message: "Fixture permission denied" };
      const content = corpus[path];
      return content === undefined ? { status: "error", message: "Fixture not found" } :
        { status: "success", message: content };
    }, text => text, EVIDENCE_BUDGET, { mode: "disabled" }, semantic, options);
    const selected = found.sources.map(source => source.path);
    const expectedPaths = [...new Set(task.expected.map(passage => passage.path))];
    const matchedPaths = expectedPaths.filter(path => selected.includes(path));
    const firstRank = selected.findIndex(path => expectedPaths.includes(path)) + 1;
    // Check text actually returned to synthesis, not merely a selected filename
    // or a range shared by multiple chunks of an exceptionally long line.
    const missingPassages = task.expected.filter(passage => !found.sources.some(source =>
      source.path === passage.path && source.evidence.message.includes(passage.text)));
    const abstained = selected.length === 0;
    const rejectionCorrect = task.expectedAbstention !== "rejected" || /rejected/.test(found.error ?? "");
    const noMatchCorrect = task.expectedAbstention !== "no-match" ||
      (/No relevant/.test(found.error ?? "") && found.trace.semantic?.status !== "failed" && !found.trace.decomposition?.facets.some(f=>f.semantic?.status==="failed"));
    const abstentionCorrect = abstained && rejectionCorrect && noMatchCorrect;
    results.push({
      id: task.id, query: task.query, expectedPaths, selected, reads: reads.length, readPaths: reads,
      hitAt1: expectedPaths.length ? expectedPaths.includes(selected[0]) : null,
      recallAt3: expectedPaths.length ? matchedPaths.length / expectedPaths.length : null,
      reciprocalRank: expectedPaths.length ? (firstRank ? 1 / firstRank : 0) : null,
      passageRecall: task.expected.length ? (task.expected.length - missingPassages.length) / task.expected.length : null,
      missingPassages, abstentionCorrect: expectedPaths.length ? null : abstentionCorrect,
      passed: expectedPaths.length ? missingPassages.length === 0 : abstentionCorrect,
      error: found.error ?? null,
      ...(found.trace.semantic ? { semantic: found.trace.semantic } : {}),
      ...(found.trace.assessment ? { assessment: found.trace.assessment } : {}),
      ...(found.trace.fusion ? { fusion: found.trace.fusion } : {}),
      ...(found.trace.decomposition ? { decomposition: found.trace.decomposition } : {}),
    });
  }
  const average = (values: (number | boolean | null)[]) => {
    const applicable = values.filter((value): value is number | boolean => value !== null);
    return applicable.length ? applicable.reduce<number>((sum, value) => sum + Number(value), 0) / applicable.length : null;
  };
  return {
    version: 1, method: (semantic?.grounding ? "bm25-corpus-v1+concept-support-v1+cosine-fallback-v1" : semantic ? "bm25-corpus-v1+cosine-fallback-v1" : "bm25-corpus-v1") + (options?.decompose ? "+query-decomposition-v1" : "") + (options?.fusion && semantic?.grounding ? "+guarded-rrf-v1" : "") + (options?.recovery && options?.fusion && semantic?.grounding ? "+anchor-recovery-v1" : ""), evidenceBudgetCharsPerSource: EVIDENCE_BUDGET,
    metrics: {
      cases: results.length,
      passed: results.filter(result => result.passed).length,
      hitAt1: average(results.map(result => result.hitAt1)),
      recallAt3: average(results.map(result => result.recallAt3)),
      mrr: average(results.map(result => result.reciprocalRank)),
      passageRecall: average(results.map(result => result.passageRecall)),
      abstentionAccuracy: average(results.map(result => result.abstentionCorrect)),
    },
    results,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const semantic = semanticFromEnv();
  const options = discoveryOptionsFromEnv();
  const report = await evaluateRetrieval(retrievalCases, documents, semantic, options);
  if (process.argv.includes("--json")) console.log(JSON.stringify(report, null, 2));
  else {
    console.table(report.results.map(result => ({
      case: result.id, selected: result.selected.join(", ") || "(none)",
      passageRecall: result.passageRecall, passed: result.passed,
      ...(options?.decompose ? { facets: result.decomposition?.facets.map(f=>f.retrieval + ":" + (f.semantic?.status ?? f.status)).join(", ")??"-" } : {}),
      ...(options?.fusion ? {fusion:result.fusion?.status??"-"} : {}),
      ...(semantic ? { semantic: result.semantic?.status ?? "-", bestScore: result.semantic?.bestScore ?? null,
        topSource: result.semantic?.topCandidates?.[0]?.sourcePath ?? "-",
        ...(semantic.grounding ? { grounded: result.semantic?.grounding?.eligibleChunks ?? null } : {}),
        ...(semantic.openCache ? { cacheHits: result.semantic?.cache?.hits ?? null, cacheMisses: result.semantic?.cache?.misses ?? null } : {}) } : {}),
    })));
    console.log(report.metrics);
    console.log(semantic ? "Fixture benchmark with local embedding fallback; no chat model calls." : "Fixture benchmark only; no model calls. Known misses are reported, not hidden.");
  }
}





