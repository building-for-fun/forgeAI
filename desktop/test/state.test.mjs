import test from "node:test";
import assert from "node:assert/strict";
import {newTurn,applyEvent} from "../renderer/state.mjs";
test("streaming fragments are replaced by canonical final answer",()=>{
  const t=newTurn();
  applyEvent(t,{type:"message.delta",text:"hello"});
  applyEvent(t,{type:"message.delta",text:" world"});
  assert.equal(t.answer,"hello world");
  applyEvent(t,{type:"result",result:"Final",is_error:false,usage:{promptTokens:123,completionTokens:12},duration_ms:1200});
  assert.equal(t.answer,"Final");assert.equal(t.usage.promptTokens,123);
  applyEvent(t,{type:"desktop.exit",receivedResult:true,code:0});
  assert.equal(t.status,"Response complete");
});
test("context and tool events retain selected source metadata",()=>{
  const t=newTurn();
  applyEvent(t,{type:"tool.started",name:"read_file"});
  applyEvent(t,{type:"tool.completed",name:"read_file",status:"success"});
  applyEvent(t,{type:"context.selected",trace:{route:"source-analysis",toolResults:[{evidence:{sourcePath:"docs/test.md",relevance:{selected:[{startLine:2,endLine:4}]},truncated:true}}]}});
  assert.equal(t.sources[0].path,"docs/test.md");assert.equal(t.tools[0].status,"success");assert.equal(t.route,"source-analysis");
});
test("cancellation and missing result do not appear successful",()=>{
  const t=newTurn();applyEvent(t,{type:"desktop.exit",cancelled:true,code:null});assert.match(t.status,/Stopped/);
  const f=newTurn();applyEvent(f,{type:"desktop.exit",code:1});assert.equal(f.error,true);
});

test("approval stays pending until matching resolution, result, or exit",()=>{
  const t=newTurn();
  applyEvent(t,{type:"approval.request",requestId:"a",tool:"edit_file",preview:"<script>literal diff</script>"});
  assert.equal(t.approval.preview,"<script>literal diff</script>");assert.match(t.status,/approval/);
  applyEvent(t,{type:"approval.resolved",requestId:"old",approved:true});assert.equal(t.approval.id,"a");
  applyEvent(t,{type:"approval.resolved",requestId:"a",approved:false});assert.equal(t.approval,null);
  applyEvent(t,{type:"approval.request",requestId:"b",tool:"run_command",preview:"bad"});assert.equal(t.approval,null);
  applyEvent(t,{type:"approval.request",requestId:"c",tool:"create_file",preview:"new file"});
  applyEvent(t,{type:"desktop.exit",cancelled:true});assert.equal(t.approval,null);
});

test("offered tool list records evidence even after final synthesis removes tools",()=>{
  const t=newTurn();assert.equal(t.offeredTools,null);
  applyEvent(t,{type:"context.selected",trace:{offeredTools:["read_file","create_file"]}});
  applyEvent(t,{type:"context.selected",trace:{offeredTools:["read_file","edit_file"]}});
  applyEvent(t,{type:"context.selected",trace:{offeredTools:[]}});
  assert.deepEqual(t.offeredTools,["read_file","create_file","edit_file"]);
});

test("corrective permission retry replaces only the in-flight answer",()=>{
  const t=newTurn();applyEvent(t,{type:"message.delta",text:"I am read-only."});
  applyEvent(t,{type:"message.reset"});assert.equal(t.answer,"");
  applyEvent(t,{type:"message.delta",text:"Requesting approval."});
  applyEvent(t,{type:"result",result:"Done",is_error:false});
  applyEvent(t,{type:"message.reset"});assert.equal(t.answer,"Done");
});
