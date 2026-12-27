import assert from "node:assert/strict";
import { validationCases, validationDocuments } from "../eval/retrieval-validation-fixtures";
import { evaluateValidation } from "../eval/retrieval-validation";
import { holdoutCases } from "../eval/retrieval-holdout-fixtures";

assert.equal(validationCases.length,25);
assert.equal(new Set(validationCases.map(c=>c.id)).size,25);
assert.ok(validationCases.every(c=>!holdoutCases.some(h=>h.query===c.query)));
for(const c of validationCases) {
  for(const p of c.expected) assert.ok(validationDocuments[p.path]?.includes(p.text),c.id);
  if(!c.expected.length) assert.ok(c.expectedAbstention,c.id);
  if(c.rejectedPath) assert.ok(validationDocuments[c.rejectedPath],c.id);
}
const offline=await evaluateValidation();
assert.equal(offline.lexical.metrics.cases,25);
assert.equal(offline.lexical.metrics.negativeCases,8);
assert.equal(offline.lexical.metrics.deniedCorrect,1);
let cacheOpens=0;
const mock=await evaluateValidation({grounding:true,minScore:0.4,timeoutMs:1000,
  async embed(inputs){return inputs.map(()=>[1,0]);},
  async openCache(){cacheOpens++;throw Error("validation must not open persistent cache");}});
assert.equal(cacheOpens,0);
assert.ok(mock.recovery && mock.fusion && mock.adaptive);
for(const suite of [mock.lexical,mock.adaptive,mock.fusion,mock.recovery]) {
  assert.equal(suite.results.length,25);
  assert.equal(suite.metrics.deniedCorrect,1);
  assert.ok(suite.results.every(r=>!r.readPaths.includes(".private/license.md")&&!r.readPaths.includes("AGENTS.md")));
}
// No quality assertion is derived from mock vectors on this new corpus.
console.log("retrieval-validation: fixture integrity, comparison and permissions ok");
