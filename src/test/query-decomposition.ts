import assert from "node:assert/strict";
import { decomposeQuery, discoveryOptionsFromEnv } from "../session/query-decomposition";
import { discoverSources, DISCOVERY_MAX_BYTES } from "../session/source-discovery";
import { evaluateHoldout } from "../eval/retrieval-holdout";

assert.deepEqual(decomposeQuery("What are job timeout and token expiration?"), ["job timeout","token expiration"]);
assert.deepEqual(decomposeQuery("How long do audit entries and access tokens last?"), ["audit entries","access tokens"]);
for (const query of ["What are read and write permissions?", "What is the difference between job timeout and token expiration?",
  "What are a.md and b.md?", "What are job timeout and access tokens and audit entries?",
  "What are job timeout or token expiration?", "What are job timeout and job timeout?"]) {
  assert.equal(decomposeQuery(query),undefined,query);
}
assert.equal(discoveryOptionsFromEnv({}),undefined);
assert.deepEqual(discoveryOptionsFromEnv({FORGE_QUERY_DECOMPOSITION:"1"}),{decompose:true});

const query = "What are job timeout and token expiration?";
const docs = {
  "docs/job.md":"# Job timeout\nJob timeout is 5 minutes.",
  "docs/auth.md":"# Token expiration\nToken expiration is 12 hours.",
};
let embeddings = 0;
async function run(files:Record<string,string>,q=query,budget=1600,decompose=true,reject=false) {
  const reads:string[] = [];
  let lists=0;
  const found = await discoverSources(q,async(name,args)=>{
    if(name==="list_files") {
      lists++;
      return {status:"success",message:JSON.stringify({files:Object.keys(files)})};
    }
    assert.equal(args.maxBytes,DISCOVERY_MAX_BYTES);
    const path=String(args.path);
    reads.push(path);
    return reject ? {status:"rejected",message:"denied"} : {status:"success",message:files[path]};
  },x=>x,budget,{mode:"disabled"},{minScore:0.45,timeoutMs:1000,grounding:true,async embed(inputs) {
    embeddings++;
    return inputs.map(()=>[1,0]);
  }},{decompose});
  assert.equal(lists,1);
  assert.equal(new Set(reads).size,reads.length);
  return {found,reads};
}
const {found,reads} = await run(docs);
assert.equal(reads.length,2);
assert.deepEqual(found.sources.map(s=>s.path),["docs/job.md","docs/auth.md"]);
assert.equal(found.trace.decomposition?.semanticDeferred,false);
assert.deepEqual(found.trace.decomposition?.facets.map(f=>[f.query,f.status,f.path]),[
  ["job timeout","selected","docs/job.md"],["token expiration","selected","docs/auth.md"]]);
assert.ok(found.trace.decomposition?.facets.every(f=>f.ranges.length>0));
assert.ok(found.sources.reduce((n,s)=>n+s.evidence.message.length,0)<=1600);
const partial = (await run({"docs/job.md":docs["docs/job.md"]})).found;
assert.equal(partial.sources.length,1);
assert.deepEqual(partial.trace.decomposition?.facets.map(f=>f.status),["selected","no-match"]);
const merged = (await run({"docs/both.md":Object.values(docs).join("\n\n")})).found;
assert.equal(merged.sources.length,1);
assert.match(merged.sources[0].evidence.message,/5 minutes/);
assert.match(merged.sources[0].evidence.message,/12 hours/);
assert.ok(merged.sources[0].evidence.message.length<=1600);
const denied=(await run(docs,query,1600,true,true)).found;
assert.equal(denied.sources.length,0);
assert.equal(denied.trace.decomposition,undefined);
assert.match(denied.error??"",/rejected/);
assert.equal(embeddings,0);
assert.equal((await run(docs,query,500)).found.trace.decomposition,undefined);
assert.equal((await run(docs,query,1600,false)).found.trace.decomposition,undefined);
const baseline=await evaluateHoldout();
const adaptive=await evaluateHoldout(undefined,{decompose:true});
assert.equal(adaptive.metrics.passed,14);
assert.equal(adaptive.metrics.falsePositiveQueries,baseline.metrics.falsePositiveQueries);
assert.equal(adaptive.metrics.deniedCorrect,baseline.metrics.deniedCorrect);
for(const result of baseline.results) {
  if(result.strictPassed) assert.ok(adaptive.results.find(r=>r.id===result.id)?.strictPassed,result.id);
}
assert.deepEqual(adaptive.results.find(r=>r.id==="cross-lifetime")?.selected,["docs/runner.md","docs/identity.md"]);
console.log("query-decomposition: ok");
