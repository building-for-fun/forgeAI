import assert from "node:assert/strict";
import { decomposeQuery, discoveryOptionsFromEnv } from "../session/query-decomposition";
import { discoverSources } from "../session/source-discovery";
import { rankSemanticEvidence } from "../session/relevance";
import { evaluateFusion } from "../eval/retrieval-fusion";
import type { SemanticOptions } from "../session/semantic";

assert.deepEqual(discoveryOptionsFromEnv({FORGE_EVIDENCE_RECOVERY:"1"}),{recovery:true});
assert.equal(decomposeQuery("What documentation is required for database migration and service deployment?"),undefined);
assert.deepEqual(decomposeQuery("What documentation is required for database migration and service deployment?",true),
  ["documentation database migration","documentation service deployment"]);
assert.equal(decomposeQuery("What documentation is required for database migration or service deployment?",true),undefined);

let calls=0, embedded=0;
const model:SemanticOptions={minScore:0.4,timeoutMs:1000,grounding:true,async embed(inputs,_signal,role){
  calls++;
  if(role==="document") embedded+=inputs.length;
  return inputs.map(()=>[1,0]);
}};
const docs=["# Credentials\nThe access token expires after an hour.",
  "# Other\nA token is allocated for a request.",
  "# Lifetime\nAn inactive session expires after a day.",
  "# Example\nforge -p \"token expiration?\""];
const old=await rankSemanticEvidence(docs,"token expiration",1600,model);
assert.equal(old.trace.status,"no-candidates");
assert.equal(calls,0);
const recovered=await rankSemanticEvidence(docs,"token expiration",1600,{...model,anchorRecovery:true});
assert.equal(recovered.trace.grounding?.recovery?.eligibleChunks,1);
assert.equal(recovered.trace.status,"matched");
assert.equal(embedded,1);
assert.match(recovered.results[0].message??"",/access token expires/);
assert.ok(recovered.results.slice(1).every(r=>r.message===undefined));
const noAnchor=await rankSemanticEvidence(["# Audit\nAudit records are stored locally."],"Audit log encryption algorithm",1600,{...model,anchorRecovery:true});
assert.equal(noAnchor.trace.status,"no-candidates");
// A literal anchor is not enough without the configured cosine threshold.
const below=await rankSemanticEvidence(docs,"token expiration",1600,{...model,anchorRecovery:true,
  async embed(inputs,_signal,role){return inputs.map(()=>role==="query"?[1,0]:[0,1]);}});
assert.equal(below.trace.status,"no-match");
const failed=await rankSemanticEvidence(docs,"token expiration",1600,{...model,anchorRecovery:true,async embed(){throw Error("offline");}});
assert.equal(failed.trace.status,"failed");
assert.deepEqual(failed.results,[]);
const report=await evaluateFusion(model,true,true);
assert.ok(report.recovered);
for(const id of ["paraphrase-consent","cross-approval","cross-lifetime"]) {
  assert.equal(report.fusion.results.find(r=>r.id===id)?.strictPassed,false,id);
  assert.equal(report.recovered.results.find(r=>r.id===id)?.strictPassed,true,id);
}
assert.equal(report.recovered.metrics.falsePositiveQueries,0);
assert.equal(report.recovered.metrics.deniedCorrect,1);
const before=calls;
const denied=await discoverSources("token expiration",async(name)=>name==="list_files"?
  {status:"success",message:JSON.stringify({files:["docs/private.md"]})}:{status:"rejected",message:"denied"},
  text=>text,1600,{mode:"disabled"},model,{fusion:true,decompose:true,recovery:true});
assert.match(denied.error??"",/rejected/);
assert.equal(calls,before);
console.log("evidence-recovery: ok (mock vectors)",report.fusion.metrics.strictPassed,"->",report.recovered.metrics.strictPassed);
