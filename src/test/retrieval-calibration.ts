import assert from "node:assert/strict";
import { calibrateRetrieval } from "../eval/retrieval-calibration";
import type { RetrievalCase } from "../eval/retrieval-fixtures";
import type { SemanticOptions } from "../session/semantic";

const cases: RetrievalCase[] = [
  { id: "answer", query: "mutation records", expected: [{path:"docs/a.md",text:"Audit log tracks writes."}] },
  { id: "negative", query: "kubernetes ingress", expected: [], expectedAbstention:"no-match" },
];
const docs = {"docs/a.md":"# Audit\nAudit log tracks writes.", "docs/b.md":"# Models\nModel providers."};
let calls = 0;
const semantic: SemanticOptions = {
  minScore: 0.45, timeoutMs: 1000,
  async embed(inputs, _signal, role) {
    calls++;
    return inputs.map(text => role === "query" ? text.includes("mutation") ? [1,0] : [0,1] :
      text.includes("Audit log") ? [0.8,0.6] : [1,0]);
  },
};
const report = await calibrateRetrieval(semantic, [0.9, 0.5, 0.7, 0.7], cases, docs);
assert.deepEqual(report.results.map(r => r.threshold), [0.5,0.7,0.9]);
assert.equal(report.embeddingRequests, calls);
assert.ok(report.reusedRequests >= report.embeddingRequests);
assert.equal(report.failedRequests, 0);
assert.deepEqual(report.results[0].falsePositiveCases, ["negative"]);
assert.deepEqual(report.results[1].falsePositiveCases, []);
assert.deepEqual(report.results[1].missedAnswerCases, []);
assert.deepEqual(report.allPassThresholds, [0.7]);
assert.deepEqual(report.results[2].missedAnswerCases, ["answer"]);
// Failed embedding calls do not become correct abstentions or get retried per threshold.
let failures = 0;
const failed = await calibrateRetrieval({...semantic, async embed() { failures++; throw Error("offline"); }}, [0.4,0.8], cases, docs);
assert.equal(failures, 2);
assert.equal(failed.failedRequests, 2);
assert.equal(failed.reusedRequests, 2);
assert.ok(failed.results.every(r => r.passed === 0 && r.failedSemanticCases.length === 2));
await assert.rejects(calibrateRetrieval(semantic, [0], cases, docs), /thresholds/);
console.log("retrieval-calibration: ok");
