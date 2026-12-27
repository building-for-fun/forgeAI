import assert from "node:assert/strict";
import { rankSemanticEvidence } from "../session/relevance";
import { retrievalConcepts, hasConceptSupport } from "../session/retrieval-concepts";
import { semanticFromEnv, type SemanticOptions } from "../session/semantic";
import { evaluateRetrieval } from "../eval/retrieval";
import { documents, retrievalCases } from "../eval/retrieval-fixtures";

assert.deepEqual(retrievalConcepts("Record records logged mutations"), ["audit-record","mutation"]);
assert.equal(hasConceptSupport(["audit-record","mutation"], "audit logs records"), false);
assert.equal(hasConceptSupport(["audit-record","mutation"], "write-class tool calls recorded"), true);
assert.equal(hasConceptSupport(["network"], "network"), false);
assert.equal(semanticFromEnv(undefined,{FORGE_SEMANTIC:"1",FORGE_SEMANTIC_GROUNDING:"1"})?.grounding,true);
const inputsSeen: string[] = [];
const options: SemanticOptions = {
  grounding:true, minScore:0.45, timeoutMs:1000,
  async embed(inputs) { inputsSeen.push(...inputs); return inputs.map(() => [1,0]); },
};
const report = await evaluateRetrieval(retrievalCases, documents, options);
assert.equal(report.metrics.passed,13);
const gap = report.results.find(r => r.id === "semantic-gap")!;
assert.deepEqual(gap.selected, ["docs/safety.md"]);
assert.deepEqual(gap.semantic?.grounding?.requiredConcepts, ["audit-record","mutation"]);
assert.equal(gap.semantic?.grounding?.eligibleChunks,1);
assert.equal(gap.semantic?.embeddedChunks,1);
const negative = report.results.find(r => r.id === "unanswerable")!;
assert.equal(negative.semantic?.grounding?.status,"insufficient-query-concepts");
assert.equal(negative.semantic?.embeddedChunks,0);
assert.equal(inputsSeen.length,2); // one query, one supported chunk; no negative requests
// Independent vocabulary examples: not just the original benchmark's audit terms.
const independent = await rankSemanticEvidence([
  "# Safety\nSandbox blocks network access.",
  "# Other\nRemote networks are available.",
  "# Other\nIsolation is provided.",
], "How are remote connections isolated?", 1600, options);
assert.equal(independent.trace.grounding?.eligibleChunks,1);
assert.ok(independent.results[0].message?.includes("Sandbox blocks network access."));
assert.equal(independent.results[1].message,undefined);
assert.equal(independent.results[2].message,undefined);
const noJointSupport = await rankSemanticEvidence([
  "# Safety\nSandbox blocks network access.",
  "# Other\nCached results are reused.",
], "Are connectivity results reused?", 1600, options);
assert.equal(noJointSupport.trace.grounding?.status,"no-supported-chunks");
assert.equal(noJointSupport.trace.embeddedChunks,0);
const masked = await rankSemanticEvidence([
  '# Example\nforge -p "Where is the record of mutations kept?"',
], "Where is the record of mutations kept?", 1600, options);
assert.equal(masked.trace.grounding?.eligibleChunks,0);
// Concept support alone is not sufficient: the configured cosine cutoff still applies.
const lowScore = await rankSemanticEvidence(["# Audit\nWrite-class calls are recorded."],
  "record of mutations",1600,{...options,async embed(inputs,_signal,role) {
    return inputs.map(() => role === "query" ? [1,0] : [0,1]);
  }});
assert.equal(lowScore.trace.status,"no-match");
console.log("semantic-grounding: ok (mock vectors; no live model)");
