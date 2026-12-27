import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { openEmbeddingIndex } from "../session/embedding-index";
import { semanticFromEnv } from "../session/semantic";
import { rankSemanticEvidence } from "../session/relevance";
import { discoverSources } from "../session/source-discovery";

const fixture = mkdtempSync(join(tmpdir(),"forge-embed-index-"));
const home = join(fixture,"home"), root = join(fixture,"project"), other = join(fixture,"other");
mkdirSync(root); mkdirSync(other);
try {
  const first = await openEmbeddingIndex("model-a",root,home);
  if (first.mode !== "sqlite") {
    // Node's earliest supported minor releases may lack the SQLite module.
    let available = true;
    try { await import("node:sqlite"); } catch { available = false; }
    assert.equal(available,false);
    console.log("embedding-index: sqlite unavailable");
  } else {
    assert.ok(first.index);
    assert.equal(first.index.put("unique private document passage",[3,4]),true);
    first.index.close();
    const reopened = await openEmbeddingIndex("model-a",root,home);
    assert.deepEqual(reopened.index?.get("unique private document passage",2),[3,4]);
    assert.equal(reopened.index?.get("unique private document passage!",2),undefined);
    assert.equal(reopened.index?.get("unique private document passage",3),undefined);
    assert.equal(reopened.index?.put("invalid",[NaN,2]),false);
    reopened.index?.close();
    const changed = await openEmbeddingIndex("model-b",root,home);
    assert.equal(changed.index?.get("unique private document passage",2),undefined);
    changed.index?.close();
    const isolated = await openEmbeddingIndex("model-a",other,home);
    assert.equal(isolated.index?.get("unique private document passage",2),undefined);
    isolated.index?.close();
    for (const path of readdirSync(join(home,"embeddings"))) {
      assert.ok(!readFileSync(join(home,"embeddings",path)).includes(Buffer.from("unique private document passage")));
    }

    const calls: string[][] = [];
    let digest = "a".repeat(64), tagCalls = 0;
    const env = {FORGE_SEMANTIC:"1",FORGE_EMBED_CACHE:"1",FORGE_EMBED_MODEL:"nomic-embed-text",FORGE_HOME:home};
    const request: typeof fetch = async (url,init) => {
      assert.equal(init?.redirect,"error");
      if (String(url).endsWith("/api/tags")) {
        tagCalls++;
        return new Response(JSON.stringify({models:[{name:"nomic-embed-text:latest",digest}]}));
      }
      assert.equal(String(url),"http://127.0.0.1:11434/api/embed");
      const inputs = JSON.parse(String(init?.body)).input as string[];
      calls.push(inputs);
      return new Response(JSON.stringify({embeddings:inputs.map(()=>[0.7,0.5])}));
    };
    const run = (text: string, query = "unrelated question") => rankSemanticEvidence(
      [text],query,1600,semanticFromEnv(undefined,env,request)!);
    const cold = await run("# Secret\nUnique authorized document.");
    assert.equal(cold.trace.cache?.misses,1);
    assert.equal(cold.trace.cache?.stored,1);
    assert.equal(cold.trace.embeddedChunks,1);
    const warm = await run("# Secret\nUnique authorized document.","another question");
    assert.equal(warm.trace.cache?.hits,1);
    assert.equal(warm.trace.embeddedChunks,0);
    assert.deepEqual(warm.results,cold.results);
    assert.equal(calls.filter(batch=>batch[0].startsWith("search_document:")).length,1);
    assert.equal(calls.filter(batch=>batch[0].startsWith("search_query:")).length,2);
    assert.equal(tagCalls,2);
    const changedText = await run("# Secret\nUnique authorized document changed.");
    assert.equal(changedText.trace.cache?.misses,1);
    digest = "b".repeat(64);
    const changedModel = await run("# Secret\nUnique authorized document.");
    assert.equal(changedModel.trace.cache?.misses,1);
    digest = "invalid";
    const unavailable = await run("# Secret\nUnique authorized document.");
    assert.equal(unavailable.trace.cache?.mode,"unavailable");
    assert.equal(unavailable.trace.embeddedChunks,1);
    const before = tagCalls;
    const denied = await discoverSources("unrelated question",async name=>name==="list_files"
      ? {status:"success",message:JSON.stringify({files:["notes.md"]})}
      : {status:"rejected",message:"Denied"},x=>x,1600,{mode:"disabled"},semanticFromEnv(undefined,env,request));
    assert.equal(denied.sources.length,0);
    assert.equal(tagCalls,before);
    assert.equal(semanticFromEnv(undefined,{...env,FORGE_REDACT:"off"},request),undefined);
    assert.equal(semanticFromEnv(undefined,{...env,FORGE_EMBED_CACHE:"0"},request)?.openCache,undefined);
    console.log("embedding-index: ok");
  }
} finally { rmSync(fixture,{recursive:true,force:true}); }
