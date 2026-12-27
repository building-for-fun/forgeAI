import assert from "node:assert/strict";
import { calibrateRetrieval } from "../eval/retrieval-calibration";
import { calibrateAdaptive } from "../eval/retrieval-adaptive-calibration";
import { adaptiveCases, adaptiveDocuments } from "../eval/retrieval-adaptive";
import type { SemanticOptions } from "../session/semantic";

let calls=0;
const semantic:SemanticOptions={minScore:0.45,timeoutMs:1000,grounding:true,
  async embed(inputs,_signal,role){
    calls++;
    return inputs.map(text=>role==="query"&&text.includes("mutation")?[0.4,Math.sqrt(0.84)]:[1,0]);
  }};
const report=await calibrateRetrieval(semantic,[0.35,0.45],adaptiveCases,adaptiveDocuments,{decompose:true});
assert.equal(report.results[0].strictPassed,4);
assert.equal(report.results[1].strictPassed,2);
assert.ok(report.results.every(r=>r.falsePositiveCases.length===0 && r.deniedCorrect===1));
assert.equal(report.embeddingRequests,calls);
assert.ok(report.reusedRequests>0);
const failed=await calibrateRetrieval({...semantic,async embed(){throw Error("offline");}},[0.35,0.45],adaptiveCases,adaptiveDocuments,{decompose:true});
assert.ok(failed.results.every(r=>r.failedSemanticCases.includes("mixed-facets")&&r.failedSemanticCases.includes("two-paraphrases")));
const both=await calibrateAdaptive(semantic,[0.35,0.45]);
assert.equal(both.focused.fixtureCases,4);
assert.equal(both.holdout.fixtureCases,22);
assert.ok(both.holdout.results.every(r=>r.deniedCorrect===1));
console.log("adaptive-calibration: ok (mock vectors)");
