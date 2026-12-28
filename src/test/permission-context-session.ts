import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { PermissionContextTrace } from "../session/permission-context";

const cwd=process.cwd(), fixture=mkdtempSync(join(tmpdir(),"forge-permission-")), home=mkdtempSync(join(tmpdir(),"forge-permission-home-"));
process.env.FORGE_HOME=home;
process.env.FORGE_NUM_CTX="8192";
process.env.LLM_MODEL="fake";
delete process.env.FORGE_TASK_PLANNING;
delete process.env.FORGE_TOOL_RECOVERY;
process.chdir(fixture);
const read=["read_file","list_files","glob_files","search_files"];
const write=[...read,"create_file","edit_file","multi_edit_file"];
const filename="forge-test.txt", content="Hello from Forge Desktop.";
const prompt=`Create a new file called ${filename} containing "${content}".`;
const refusal="I cannot create or modify files because I am a read-only AI assistant.";
type Payload = {messages:{role:string;content:string|null}[];tools?:{function:{name:string}}[]};
const payloads:Payload[]=[];
const traces:PermissionContextTrace[]=[];
let stage:"read"|"reject"|"approve"|"review"|"downgrade"="read";
const updated = "Forge Desktop permissions are working correctly.";
let editCalls=0, resets=0, approvals=0;
const server=createServer((req,res)=>{
  if (!req.url?.endsWith("/chat/completions")) { req.resume(); res.end("{}"); return; }
  let body="";
  req.on("data",chunk=>{body+=chunk;});
  req.on("end",()=>{
    const payload=JSON.parse(body) as Payload;
    payloads.push(payload);
    const chunk=(delta:object,finish:string|null=null)=>"data: "+JSON.stringify({
      id:"permission",object:"chat.completion.chunk",created:0,model:"fake",
      choices:[{index:0,delta,finish_reason:finish}],
    })+"\n\n";
    res.writeHead(200,{"content-type":"text/event-stream"});
    if(stage==="read"||stage==="downgrade") {
      res.write(chunk({content:refusal},"stop"));
    } else if(stage==="review") {
      const step=++editCalls;
      const call=(name:string,args:object)=>chunk({tool_calls:[{index:0,id:"review-"+step,type:"function",function:{name,arguments:JSON.stringify(args)}}]},"tool_calls");
      if(step===1)res.write(call("read_file",{path:filename}));
      else if(step===2)res.write(chunk({content:"Please confirm if you would like me to proceed with this update."},"stop"));
      else if(step===3)res.write(call("edit_file",{path:filename,oldText:content,newText:updated}));
      else res.write(chunk({content:"The edit was applied."},"stop"));
    } else if(++editCalls===1 && stage==="reject") {
      // Simulate a stubborn model that repeats the refusal even after the mode note.
      res.write(chunk({content:refusal},"stop"));
    } else if(editCalls===(stage==="reject"?2:1)) {
      res.write(chunk({tool_calls:[{index:0,id:"create",type:"function",function:{name:"create_file",arguments:JSON.stringify({path:filename,content})}}]},"tool_calls"));
    } else {
      res.write(chunk({content:stage==="reject"?"The change was rejected.":"The file was created."},"stop"));
    }
    res.end("data: [DONE]\n\n");
  });
});
await new Promise<void>(resolve=>server.listen(0,resolve));
process.env.LLM_BASE_URL="http://127.0.0.1:"+(server.address() as {port:number}).port+"/v1";
try {
  const {runForge}=await import("../sdk");
  const {listSessions}=await import("../session/store");
  const {projectTrust}=await import("../permissions/trust");
  const root=projectTrust().root;
  const onEvent: NonNullable<import("../sdk").RunOptions["onEvent"]> = event=>{
    if(event.type==="context.selected"&&event.trace.permissionContext)traces.push(event.trace.permissionContext);
    if(event.type==="message.reset")resets++;
  };
  const first=await runForge({prompt,profile:"general",allowedTools:read,maxTurns:5,onEvent});
  assert.equal(first.result,refusal);
  assert.equal(existsSync(filename),false);
  assert.equal(payloads[0].tools?.length,4);

  stage="reject";
  const rejected=await runForge({prompt,profile:"general",allowedTools:write,writePolicy:"review",resume:first.sessionId,maxTurns:5,onEvent,onApproval:async request=>{
    approvals++;assert.equal(request.tool,"create_file");assert.match(request.preview,/Hello from Forge Desktop/);
    assert.equal(existsSync(filename),false);return false;
  }});
  assert.equal(rejected.sessionId,first.sessionId);
  assert.equal(approvals,1);assert.equal(resets,1);assert.equal(existsSync(filename),false);
  assert.equal(rejected.tools.find(t=>t.name==="create_file")?.status,"rejected");
  assert.equal(payloads[1].tools?.length,7);
  assert.ok(payloads[1].messages.some(m=>m.role==="user"&&m.content?.includes("current permission: edit; previous turn: read-only")));
  assert.ok(!payloads[1].messages.some(m=>m.role==="assistant"&&m.content===refusal));
  assert.ok(payloads[2].messages.some(m=>m.content?.includes("incorrectly described this turn as read-only")));
  assert.ok(traces.some(t=>t.suppressedRefusals===1&&t.correctiveRetry));
  assert.equal(listSessions(root,"general")[0].turns[0][1].content,refusal);

  stage="approve";editCalls=0;
  const approved=await runForge({prompt,profile:"general",allowedTools:write,writePolicy:"review",resume:first.sessionId,maxTurns:5,onEvent,onApproval:async()=>{
    approvals++;assert.equal(existsSync(filename),false);return true;
  }});
  assert.equal(approved.tools.find(t=>t.name==="create_file")?.status,"success");
  assert.equal(readFileSync(filename,"utf8"),content);
  assert.equal(approvals,2);assert.equal(resets,1);

  // Even after an approved creation in this conversation, each later edit
  // requests its own native approval. A textual confirmation after a read
  // triggers a bounded correction without silently applying the edit.
  stage="review";
  const updatePrompt=`Update ${filename} by replacing "${content}" with "${updated}". Show me the proposed changes before applying them.`;
  for (const allow of [false,true]) {
    editCalls=0;
    const edited=await runForge({prompt:updatePrompt,profile:"general",allowedTools:write,writePolicy:"review",resume:first.sessionId,maxTurns:6,onEvent,onApproval:async request=>{
      approvals++;
      assert.equal(request.tool,"edit_file");
      assert.match(request.preview,/Forge Desktop permissions are working correctly/);
      assert.equal(readFileSync(filename,"utf8"),content);
      return allow;
    }});
    assert.equal(edited.tools.find(t=>t.name==="edit_file")?.status,allow?"success":"rejected");
    assert.equal(readFileSync(filename,"utf8"),allow?updated:content);
    assert.ok(payloads.some(p=>p.messages.some(m=>m.content?.includes("Submit the requested file change through the offered edit tool"))));
  }
  assert.equal(approvals,4);assert.equal(resets,3);
  stage="downgrade";
  await runForge({prompt:"Create a file called blocked.txt",profile:"general",allowedTools:read,resume:first.sessionId,maxTurns:5,onEvent});
  const last=payloads.at(-1)!;
  assert.equal(last.tools?.length,4);
  assert.ok(last.messages.some(m=>m.role==="user"&&m.content?.includes("current permission: read-only; previous turn: edit")));
  assert.equal(existsSync("blocked.txt"),false);
  assert.equal(listSessions(root,"general")[0].permissionContextMode,"read-only");
} finally {
  server.close();process.chdir(cwd);
  rmSync(fixture,{recursive:true,force:true});rmSync(home,{recursive:true,force:true});
}
console.log("permission-context-session: ok");
