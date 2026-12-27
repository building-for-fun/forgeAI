import assert from "node:assert/strict";
import { assessEvidence } from "../session/evidence-assessment";
import { discoverSources } from "../session/source-discovery";
import { discoveryOptionsFromEnv } from "../session/query-decomposition";
import { evaluateHoldout } from "../eval/retrieval-holdout";
import type { SemanticOptions } from "../session/semantic";

assert.deepEqual(discoveryOptionsFromEnv({FORGE_EVIDENCE_ASSESSMENT:"1"}),{assessment:true});
const result=assessEvidence("mutation journal",[],[{path:"docs/a.md",passages:["Writes.","Audit logs."]}]);
assert.equal(result.selected.union.matchedTerms,0);
assert.deepEqual(result.selected.union.matchedConcepts,["audit-record","mutation"]);
assert.equal(result.selected.sources[0].bestPassage?.matchedConcepts.length,1);
assert.equal(result.semanticValidation,false);

const docs:Record<string,string>={"docs/runner.md":"# Job timeout\nJob timeout is 5 minutes.\nforge -p \"encryption?\"",
  "docs/a.md":"# Journal\nJournal of writes.","docs/b.md":"# Tokens\nAccess tokens expire."};
let calls=0;
const semantic:SemanticOptions={grounding:true,minScore:0.4,timeoutMs:1000,async embed(inputs){calls++;return inputs.map(()=>[1,0]);}};
async function run(query:string,assessment:boolean,denied=false,model?:SemanticOptions,fusion=false,decompose=false) {
  return discoverSources(query,async(name,args)=>{
    if(name==="list_files")return {status:"success",message:JSON.stringify({files:Object.keys(docs)})};
    return denied?{status:"rejected",message:"denied"}:{status:"success",message:docs[String(args.path)]};
  },text=>text,1600,{mode:"disabled"},model,{assessment,fusion,decompose});
}
const before=await run("timeout encryption ranked",false);
const after=await run("timeout encryption ranked",true);
assert.deepEqual(after.sources,before.sources);
assert.equal(before.trace.assessment,undefined);
assert.deepEqual(after.trace.assessment?.selected.union.missingTerms,["encryption","ranked"]);
assert.ok(!JSON.stringify(after.trace.assessment).includes("5 minutes"));
const blocked=await run("journal encryption algorithm",true,false,semantic,true);
assert.equal(blocked.sources.length,0);
assert.equal(blocked.trace.fusion?.status,"no-match");
assert.ok(blocked.trace.assessment?.lexical.sources.length);
assert.deepEqual(blocked.trace.assessment?.selected.sources,[]);
const matched=await run("mutation journal",true,false,semantic,true);
assert.equal(matched.trace.fusion?.status,"matched");
assert.deepEqual(matched.trace.assessment?.selected.union.matchedConcepts,["audit-record","mutation"]);
const facets=await run("What are job timeout and access tokens?",true,false,undefined,false,true);
assert.deepEqual(facets.sources.map(s=>s.path),["docs/runner.md","docs/b.md"]);
assert.ok(facets.trace.decomposition?.facets.every(f=>f.assessment?.selected.union.matchedTerms===2));
const count=calls;
const denied=await run("mutation journal",true,true,semantic,true,true);
assert.equal(denied.trace.assessment,undefined);
assert.equal(denied.trace.decomposition,undefined);
assert.equal(calls,count);
const base=await evaluateHoldout(undefined,{decompose:true});
const assessed=await evaluateHoldout(undefined,{decompose:true,assessment:true});
assert.deepEqual(base.metrics,assessed.metrics);
assert.deepEqual(base.results.map(r=>r.selected),assessed.results.map(r=>r.selected));
console.log("evidence-assessment: ok (offline and mock vectors)");
