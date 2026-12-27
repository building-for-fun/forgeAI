import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { evaluateRetrieval } from "./retrieval";
import { documents, retrievalCases, type RetrievalCase } from "./retrieval-fixtures";
import { semanticFromEnv, unitVectors, type SemanticOptions } from "../session/semantic";
import type { DiscoveryOptions } from "../session/query-decomposition";

const MAX_VECTORS = 256;
const DEFAULT_THRESHOLDS = Array.from({ length: 37 }, (_, i) => (100 + i * 25) / 1000);

/** Evaluate the actual discovery/selection path at each cutoff, reusing only
 * validated embedding batches in memory for the duration of this fixture run.
 * The role and ordered inputs are part of the cache key; errors are replayed
 * rather than silently retrying against a different backend state. */
export async function calibrateRetrieval(
  semantic: SemanticOptions,
  thresholds: readonly number[] = [...DEFAULT_THRESHOLDS, semantic.minScore],
  cases: readonly RetrievalCase[] = retrievalCases,
  corpus: Readonly<Record<string, string>> = documents,
  options?: DiscoveryOptions,
) {
  const ordered = [...new Set(thresholds)].sort((a,b) => a-b);
  if (!ordered.length || ordered.length > 101 || ordered.some(n => !Number.isFinite(n) || n < 0.1 || n > 1)) {
    throw new Error("Expected 1–101 thresholds between 0.1 and 1.");
  }
  const batches = new Map<string, number[][] | null>();
  let requests = 0, reusedRequests = 0, cachedVectors = 0, failedRequests = 0;
  const memoized: SemanticOptions = {
    ...semantic,
    openCache: undefined, // calibration intentionally never persists vectors
    async embed(inputs, signal, role) {
      signal.throwIfAborted();
      const key = JSON.stringify([role, inputs]);
      if (batches.has(key)) {
        reusedRequests++;
        const cached = batches.get(key);
        if (!cached) throw new Error("Cached embedding request failed");
        return cached;
      }
      if (cachedVectors + inputs.length > MAX_VECTORS || batches.size >= MAX_VECTORS) {
        throw new Error("Calibration cache capacity exceeded");
      }
      requests++;
      try {
        const raw = await semantic.embed(inputs, signal, role);
        unitVectors(raw, inputs.length); // validate without modifying the original score inputs
        const vectors = (raw as number[][]).map(vector => [...vector]);
        batches.set(key, vectors);
        cachedVectors += vectors.length;
        return vectors;
      } catch {
        semantic.signal?.throwIfAborted();
        failedRequests++;
        batches.set(key, null);
        throw new Error("Embedding request failed during calibration");
      }
    },
  };
  const results = [];
  for (const threshold of ordered) {
    const report = await evaluateRetrieval(cases, corpus, { ...memoized, minScore: threshold }, options);
    results.push({
      threshold, ...report.metrics,
      strictPassed: report.results.filter(r=>r.passed && r.selected.every(path=>r.expectedPaths.includes(path))).length,
      deniedCorrect: report.results.filter((r,i)=>cases[i].expectedAbstention==="rejected" && r.abstentionCorrect).length,
      missedAnswerCases: report.results.filter(r => r.expectedPaths.length && !r.passed).map(r => r.id),
      falsePositiveCases: report.results.filter(r => !r.expectedPaths.length && r.selected.length).map(r => r.id),
      failedSemanticCases: report.results.filter(r => r.semantic?.status === "failed" || r.decomposition?.facets.some(f=>f.semantic?.status==="failed")).map(r => r.id),
    });
  }
  return {
    model: semantic.model ?? "injected",
    grounding: semantic.grounding === true,
    fixtureCases: cases.length,
    embeddingRequests: requests,
    reusedRequests,
    cachedVectors,
    failedRequests,
    allPassThresholds: results.filter(r => r.passed === cases.length).map(r => r.threshold),
    results,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const semantic = semanticFromEnv();
  if (!semantic) {
    console.error("Enable local embeddings with FORGE_SEMANTIC=1 (and redaction enabled).");
    process.exitCode = 1;
  } else {
    const report = await calibrateRetrieval(semantic);
    if (process.argv.includes("--json")) console.log(JSON.stringify(report, null, 2));
    else {
      console.table(report.results.map(r => ({
        cutoff: r.threshold, passed: r.passed, recallAt3: r.recallAt3, passageRecall: r.passageRecall,
        abstention: r.abstentionAccuracy, missed: r.missedAnswerCases.join(", ") || "-",
        falsePositives: r.falsePositiveCases.join(", ") || "-", failed: r.failedSemanticCases.join(", ") || "-",
      })));
      console.log("Model:", report.model, "| grounding:", report.grounding, "| requests:", report.embeddingRequests, "| reused:", report.reusedRequests);
      console.log("All-pass cutoffs:", report.allPassThresholds.length ? report.allPassThresholds.join(", ") : "(none)");
      console.log("Synthetic fixture calibration only. No defaults changed. No vectors persisted.");
    }
  }
}


