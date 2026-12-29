import test from "node:test";
import assert from "node:assert/strict";
import {buildCatalog} from "../scripts/model-options.mjs";
import {newTurn,applyEvent} from "../renderer/state.mjs";

test("installed and explicitly configured models are grouped and deduplicated",()=>{
  const result=buildCatalog(["qwen3:4b","qwen3:4b","forge-fast:latest"],[{name:"openai",models:["gpt-4o"],apiKey:"secret",baseUrl:"https://secret.example"}],"forge-fast");
  assert.deepEqual(result.choices.map(x=>x.ref),["ollama/qwen3:4b","ollama/forge-fast:latest","openai/gpt-4o"]);
  assert.ok(!JSON.stringify(result).includes("secret"));
  assert.equal(result.defaultModel,"forge-fast");
});
test("unreachable and empty servers preserve configured default",()=>{
  assert.equal(buildCatalog(null,[],"forge-fast").localStatus,"unreachable");
  assert.equal(buildCatalog([],[],"forge-fast").localStatus,"empty");
  assert.deepEqual(buildCatalog(["--yes","x y","a".repeat(129)],[],"forge-fast").choices,[]);
});
test("model timing tracks progress and finished metrics independently of total time",()=>{
  const t=newTurn();
  applyEvent(t,{type:"model.progress",model:"qwen3",phase:"waiting",elapsedMs:15000,firstChunkMs:null},()=>100);
  assert.equal(t.modelRunning,true);assert.equal(t.progressAt,100);
  applyEvent(t,{type:"model.finished",model:"qwen3",metrics:{elapsedMs:22000,firstChunkMs:18000,providerUsage:{promptTokens:100,completionTokens:20}}},()=>200);
  assert.equal(t.modelRunning,false);assert.equal(t.modelProgress.firstChunkMs,18000);assert.equal(t.calls,1);
  applyEvent(t,{type:"desktop.exit",cancelled:true});
  assert.equal(t.modelRunning,false);
});
