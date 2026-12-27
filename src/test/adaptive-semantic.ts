import assert from "node:assert/strict";
import { discoverSources } from "../session/source-discovery";
import { evaluateRetrieval } from "../eval/retrieval";
import { SEMANTIC_MAX_CHUNKS, type SemanticOptions } from "../session/semantic";

const query = "What are job timeout and mutation journal?";
const docs = {"docs/runner.md":"# Job timeout\nJob timeout is 5 minutes.",
  "docs/ledger.md":"# Audit\nWrites are recorded in audit logs.",
  "docs/releases.md":"# Release\nRelease versions are tagged."};
let queryCalls:string[] = [], documentChunks=0;
const semantic:SemanticOptions = {minScore:0.5,timeoutMs:1000,grounding:true,
  async embed(inputs,_signal,role) {
    if(role==="query") queryCalls.push(...inputs);
    else documentChunks+=inputs.length;
    return inputs.map(()=>[1,0]);
  }};
async function run(q=query, files:Record<string,string>=docs, options:SemanticOptions|undefined=semantic, deny=false) {
  let lists=0;
  const reads:string[]=[];
  const found=await discoverSources(q,async(name,args)=>{
    if(name==="list_files") {lists++;return {status:"success",message:JSON.stringify({files:Object.keys(files)})};}
    const path=String(args.path); reads.push(path);
    return deny ? {status:"rejected",message:"denied"} : {status:"success",message:files[path]};
  },x=>x,1600,{mode:"disabled"},options,{decompose:true});
  assert.equal(lists,1);
  assert.equal(new Set(reads).size,reads.length);
  assert.ok(reads.length<=8);
  assert.ok(found.sources.reduce((n,s)=>n+s.evidence.message.length,0)<=1600);
  return found;
}
const found=await run();
assert.deepEqual(found.sources.map(s=>s.path),["docs/runner.md","docs/ledger.md"]);
assert.deepEqual(queryCalls,["mutation journal"]);
assert.equal(documentChunks,1);
assert.deepEqual(found.trace.decomposition?.facets.map(f=>[f.retrieval,f.semantic?.status]),[["lexical","skipped-lexical"],["semantic","matched"]]);
assert.equal(found.trace.decomposition?.semanticBudgetChunks,64);
assert.equal(found.trace.decomposition?.facets[1].semantic?.topCandidates?.[0].sourcePath,"docs/ledger.md");
assert.match(found.sources[1].evidence.message,/Writes are recorded/);
queryCalls=[];documentChunks=0;
const both=await run("What are publication revisions and mutation journal?");
assert.deepEqual(both.sources.map(s=>s.path),["docs/releases.md","docs/ledger.md"]);
assert.deepEqual(queryCalls,["publication revisions","mutation journal"]);
assert.equal(both.trace.decomposition?.semanticBudgetChunks,32);
assert.equal(documentChunks,2);
queryCalls=[];documentChunks=0;
const many = {"docs/many.md":Array.from({length:80},(_,i)=>"# Section "+i+"\n"+"unrelated material ".repeat(12)).join("\n\n")};
const capped=await run("What are publication revisions and mutation journal?",many,{...semantic,grounding:false});
assert.ok(capped.trace.decomposition?.facets.every(f=>f.semantic?.capped));
assert.equal(documentChunks,SEMANTIC_MAX_CHUNKS);
assert.equal(queryCalls.length,2);
const merged=await run(query,{"docs/both.md":docs["docs/runner.md"]+"\n\n"+docs["docs/ledger.md"]});
assert.equal(merged.sources.length,1);
assert.match(merged.sources[0].evidence.message,/5 minutes/);
assert.match(merged.sources[0].evidence.message,/Writes are recorded/);
const failed=await run(query,docs,{...semantic,async embed(){throw Error("unavailable");}});
assert.deepEqual(failed.sources.map(s=>s.path),["docs/runner.md"]);
assert.equal(failed.trace.decomposition?.facets[1].semantic?.status,"failed");
const noMatch=await run(query,docs,{...semantic,async embed(inputs,_signal,role){return inputs.map(()=>role==="query"?[1,0]:[0,1]);}});
assert.equal(noMatch.trace.decomposition?.facets[1].semantic?.status,"no-match");
assert.equal(noMatch.trace.decomposition?.facets[1].retrieval,"none");
const caseDenied=await run(query,docs,{...semantic,async embed(){assert.fail("denied read must never embed");}},true);
assert.equal(caseDenied.sources.length,0);
assert.match(caseDenied.error??"",/rejected/);
const failedEval=await evaluateRetrieval([{id:"failed",query:"What are publication revisions and mutation journal?",expected:[],expectedAbstention:"no-match"}],docs,
  {...semantic,async embed(){throw Error("unavailable");}},{decompose:true});
assert.equal(failedEval.results[0].abstentionCorrect,false);
const noSemantic=await discoverSources(query,async(name,args)=>name==="list_files"?{status:"success",message:JSON.stringify({files:Object.keys(docs)})}:
  {status:"success",message:docs[String(args.path) as keyof typeof docs]},x=>x,1600,{mode:"disabled"},undefined,{decompose:true});
assert.equal(noSemantic.sources.length,1);
console.log("adaptive-semantic: ok");
