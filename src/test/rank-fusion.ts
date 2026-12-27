import assert from "node:assert/strict";
import { discoverSources } from "../session/source-discovery";
import { guardedRrf, weakLexicalCoverage } from "../session/rank-fusion";
import { discoveryOptionsFromEnv } from "../session/query-decomposition";
import type { SemanticOptions } from "../session/semantic";

assert.equal(weakLexicalCoverage(1,1),false);
assert.equal(weakLexicalCoverage(2,4),true);
assert.equal(weakLexicalCoverage(2,3),false);
assert.deepEqual(discoveryOptionsFromEnv({FORGE_RETRIEVAL_FUSION:"1"}),{fusion:true});
const lex=[{path:"lex-only"},{path:"both"}], sem=[{path:"sem-only"},{path:"both"}];
assert.deepEqual(guardedRrf(lex,sem).map(r=>r.source.path),["both","sem-only"]);
assert.deepEqual(guardedRrf(lex,[]),[]);

const docs={"docs/a.md":"# Journal\nJournal of writes.", "docs/b.md":"# Audit\nAudit logs track edits.", "docs/c.md":"# Journal\nJournal of flowers.", "docs/runner.md":"# Job timeout\nJob timeout is 5 minutes."};
let queries=0, embeds=0;
const semantic:SemanticOptions={minScore:0.4,timeoutMs:1000,grounding:true,async embed(inputs,_signal,role){
  if(role==="query")queries++;else embeds+=inputs.length;
  return inputs.map(t=>role==="document"&&t.includes("Journal of writes")?[0.8,0.6]:[1,0]);
}};
async function run(query:string,opts={fusion:true,decompose:true},model:SemanticOptions|undefined=semantic,denied=false){
  let listed=0;
  const reads:string[]=[];
  const result=await discoverSources(query,async(name,args)=>{
    if(name==="list_files"){listed++;return {status:"success",message:JSON.stringify({files:Object.keys(docs)})};}
    const path=String(args.path) as keyof typeof docs;reads.push(path);
    return denied?{status:"rejected",message:"denied"}:{status:"success",message:docs[path]};
  },x=>x,1600,{mode:"disabled"},model,opts);
  assert.equal(listed,1);
  assert.equal(reads.length,new Set(reads).size);
  return result;
}
const direct=await run("mutation journal");
assert.equal(direct.trace.fusion?.status,"matched");
assert.deepEqual(direct.sources.map(s=>s.path),["docs/a.md","docs/b.md"]);
assert.ok(direct.sources.every(s=>s.evidence.evidence.relevance?.method==="cosine-fallback-v1"));
assert.equal(queries,1);
assert.equal(embeds,2);
const queryCount=queries;
const strong=await run("job timeout");
assert.equal(strong.trace.semantic?.status,"skipped-lexical");
assert.equal(strong.trace.fusion,undefined);
assert.equal(queries,queryCount);
const mixed=await run("What are job timeout and mutation journal?");
assert.deepEqual(mixed.sources.map(s=>s.path),["docs/runner.md","docs/a.md"]);
assert.deepEqual(mixed.trace.decomposition?.facets.map(f=>f.retrieval),["lexical","fusion"]);
assert.equal(mixed.trace.decomposition?.semanticBudgetChunks,64);
assert.ok(mixed.sources.reduce((n,s)=>n+s.evidence.message.length,0)<=1600);
const negative=await run("journal encryption algorithm");
assert.equal(negative.sources.length,0);
assert.equal(negative.trace.fusion?.status,"no-match");
const failed=await run("mutation journal",{fusion:true,decompose:true},{...semantic,async embed(){throw Error("unavailable");}});
assert.equal(failed.sources.length,0);
assert.equal(failed.trace.fusion?.status,"failed");
assert.equal(failed.trace.semantic?.status,"failed");
const before=queries;
const original=await run("mutation journal",{fusion:false,decompose:true});
assert.equal(original.trace.fusion,undefined);
assert.equal(queries,before);
const ungrounded=await run("mutation journal",{fusion:true,decompose:true},{...semantic,grounding:false});
assert.equal(ungrounded.trace.fusion,undefined);
assert.equal(queries,before);
const denied=await run("mutation journal",{fusion:true,decompose:true},semantic,true);
assert.equal(denied.sources.length,0);
assert.equal(queries,before);
console.log("rank-fusion: ok (mock vectors)");
