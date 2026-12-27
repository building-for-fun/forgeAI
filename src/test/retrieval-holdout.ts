import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { evaluateHoldout } from "../eval/retrieval-holdout";
import { holdoutCases, holdoutDocuments } from "../eval/retrieval-holdout-fixtures";
import { retrievalCases } from "../eval/retrieval-fixtures";

const ids = new Set(holdoutCases.map(c=>c.id));
assert.equal(ids.size,holdoutCases.length);
assert.ok(retrievalCases.every(c=>!ids.has(c.id)));
for(const task of holdoutCases) {
  for(const expected of task.expected) assert.ok(holdoutDocuments[expected.path]?.includes(expected.text),task.id);
  assert.equal(!task.expected.length,!!task.expectedAbstention,task.id);
}
const report = await evaluateHoldout();
assert.deepEqual(await evaluateHoldout(),report);
const baseline = JSON.parse(await readFile(new URL("../../docs/retrieval-holdout-baseline.json",import.meta.url),"utf8")) as typeof report;
assert.equal(report.metrics.cases,baseline.metrics.cases);
assert.deepEqual(report.results.map(r=>r.id),baseline.results.map(r=>r.id));
for(const key of ["passed","strictPassed","macroSourcePrecision","recallAt3","passageRecall","negativeAbstention","deniedCorrect"] as const) {
  assert.ok(report.metrics[key]!==null && baseline.metrics[key]!==null && report.metrics[key]! >= baseline.metrics[key]!,key+" regressed");
}
assert.ok(report.metrics.falsePositiveQueries<=baseline.metrics.falsePositiveQueries);
assert.ok(report.metrics.extraSources<=baseline.metrics.extraSources);
for(const result of report.results) {
  assert.ok(result.readPaths.every(path=>path.startsWith("docs/")));
  assert.ok(result.reads<=8 && result.selected.length<=3);
  if(baseline.results.find(r=>r.id===result.id)?.strictPassed) assert.ok(result.strictPassed,result.id+" regressed");
}
assert.equal(report.metrics.deniedCorrect,1);
assert.equal(report.metrics.embeddingFailures,0);
assert.equal(report.metrics.embeddedDocumentChunks,0);
// Independent evaluation intentionally disables persistent cache even when supplied.
let cacheCalls=0;
const mocked = await evaluateHoldout({minScore:0.45,timeoutMs:1000,grounding:true,
  async embed(inputs) {return inputs.map(()=>[1,0]);},
  async openCache() {cacheCalls++;throw Error("must not persist");},
});
assert.equal(cacheCalls,0);
assert.equal(mocked.metrics.cases,report.metrics.cases);
assert.equal(mocked.metrics.deniedCorrect,1);
assert.ok(mocked.metrics.embeddedDocumentChunks>0);
console.log("retrieval-holdout: ok");
