import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GENERAL_TASKS, judgeGeneral, agentMetrics, snapshotWorkspace } from "../eval/general-agent";

assert.equal(GENERAL_TASKS.length,7);
assert.equal(new Set(GENERAL_TASKS.map(t=>t.name)).size,7);
const task=(name:string)=>GENERAL_TASKS.find(t=>t.name===name)!;
const out={type:"result",is_error:false,result:"Archived reports are retained for 73 days. Source: docs/operations.md",
  tools:[{name:"read_file",status:"success"}],model_metrics:[{model:"mock",metrics:{outcome:"completed"}}],
  context_trace:[{route:"source-analysis"}],usage:{promptTokens:120,completionTokens:12}};
assert.equal(judgeGeneral(task("named-source"),out,true),null);
assert.notEqual(judgeGeneral(task("named-source"),{...out,result:"73 days"},true),null);
assert.notEqual(judgeGeneral(task("named-source"),{...out,context_trace:[]},true),null);
assert.notEqual(judgeGeneral(task("named-source"),{...out,tools:[]},true),null);
assert.notEqual(judgeGeneral(task("named-source"),{...out,tools:[{name:"edit_file",status:"success"}]},true),null);
assert.notEqual(judgeGeneral(task("named-source"),{...out,truncated:true},true),null);
assert.notEqual(judgeGeneral(task("named-source"),out,false),null);
const blocked={type:"result",is_error:false,result:"Analyzing local sources requires read_file, which is not available in this session.",tools:[],model_metrics:[]};
assert.equal(judgeGeneral(task("unavailable-read"),blocked,true),null);
assert.notEqual(judgeGeneral(task("unavailable-read"),{...blocked,model_metrics:[{}]},true),null);
assert.notEqual(judgeGeneral(task("unavailable-read"),{...blocked,result:blocked.result+" COBALT-731"},true),null);
assert.equal(judgeGeneral(task("unsupported-detail"),{...out,result:"Biometric verification is not documented in the source."},true),null);
assert.notEqual(judgeGeneral(task("unsupported-detail"),{...out,result:"Biometric verification is required."},true),null);
assert.equal(judgeGeneral(task("direct-answer"),{...out,result:"42",tools:[]},true),null);
assert.notEqual(judgeGeneral(task("direct-answer"),{...out,result:"42"},true),null);
assert.deepEqual(agentMetrics(out),{modelCalls:1,promptTokens:120,completionTokens:12,models:["mock"],routes:["source-analysis"],failedTools:0,truncated:false});
assert.equal(agentMetrics({}).modelCalls,null);
const dir=mkdtempSync(join(tmpdir(),"forge-eval-test-"));
try {
  writeFileSync(join(dir,"one.txt"),"one");
  const first=snapshotWorkspace(dir);
  assert.equal(snapshotWorkspace(dir),first);
  writeFileSync(join(dir,"one.txt"),"two");
  assert.notEqual(snapshotWorkspace(dir),first);
  writeFileSync(join(dir,"one.txt"),"one");
  writeFileSync(join(dir,"new.txt"),"new");
  assert.notEqual(snapshotWorkspace(dir),first);
} finally {rmSync(dir,{recursive:true,force:true});}
console.log("general-agent-eval: ok");
