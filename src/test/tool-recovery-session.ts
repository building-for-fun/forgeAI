import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ContextTrace } from "../session/evidence";

const cwd=process.cwd(), fixture=mkdtempSync(join(tmpdir(),"forge-recovery-")), home=mkdtempSync(join(tmpdir(),"forge-recovery-home-"));
process.env.FORGE_HOME=home;
process.env.FORGE_NUM_CTX="8192";
process.env.LLM_MODEL="fake";
process.chdir(fixture);
writeFileSync("available.md","Some evidence.");
let requests=0, progress=false;
const server=createServer((req,res)=>{
  if (!req.url?.endsWith("/chat/completions")) { req.resume(); res.end("{}"); return; }
  let body="";
  req.on("data",chunk=>{body+=chunk;});
  req.on("end",()=>{
    requests++;
    const payload=JSON.parse(body);
    const chunk=(delta:object,finish:string|null=null)=>"data: "+JSON.stringify({
      id:"recovery",object:"chat.completion.chunk",created:0,model:"fake",
      choices:[{index:0,delta,finish_reason:finish}],
    })+"\n\n";
    const args = requests===1 ? '{"path":"missing.md","startLine":1}' :
      progress && requests===2 ? '{"path":"available.md"}' : '{"startLine":1, "path":"missing.md"}';
    const call={index:0,id:"call_"+requests,type:"function",function:{name:"read_file",arguments:args}};
    res.writeHead(200,{"content-type":"text/event-stream"});
    if (!payload.tools?.length || requests>=4) {
      // Even an unsolicited native tool call must not run after early wrap-up.
      res.write(chunk({content:"Could not establish the missing details.",...(!payload.tools?.length?{tool_calls:[call]}:{})},"stop"));
    } else {
      res.write(chunk({tool_calls:[call]},"tool_calls"));
    }
    res.end("data: [DONE]\n\n");
  });
});
await new Promise<void>(resolve=>server.listen(0,resolve));
process.env.LLM_BASE_URL="http://127.0.0.1:"+(server.address() as {port:number}).port+"/v1";
try {
  const { createAgentSession } = await import("../agent");
  async function run(enabled:boolean, successfulRead=false) {
    if(enabled) process.env.FORGE_TOOL_RECOVERY="1";
    else delete process.env.FORGE_TOOL_RECOVERY;
    requests=0;progress=successfulRead;
    const traces:ContextTrace[]=[];
    const completed:string[]=[];
    const session=createAgentSession({profile:"general",maxTurns:6,allowedTools:["read_file"],onEvent:event=>{
      if(event.type==="context.selected") traces.push(event.trace);
      if(event.type==="tool.completed") completed.push(event.status);
    }});
    const answer=await session.send("Investigate the missing report before describing what is known.");
    return {answer,requests,traces,completed};
  }
  const enabled=await run(true);
  assert.equal(enabled.requests,3);
  assert.deepEqual(enabled.completed,["error","error"]);
  assert.equal(enabled.traces.at(-1)?.toolRecovery?.forcedFinal,true);
  assert.equal(enabled.traces.at(-1)?.toolRecovery?.loopBlockedCalls,1);
  assert.deepEqual(enabled.traces.at(-1)?.offeredTools,[]);
  assert.match(enabled.answer,/Could not establish/);
  const disabled=await run(false);
  assert.equal(disabled.requests,4);
  assert.equal(disabled.completed.length,3);
  assert.ok(disabled.traces.every(trace=>trace.toolRecovery===undefined));
  const successful=await run(true,true);
  assert.equal(successful.requests,4);
  assert.deepEqual(successful.completed,["error","success","error"]);
  assert.ok(successful.traces.every(trace=>trace.toolRecovery?.forcedFinal===false));
} finally {
  server.close();
  process.chdir(cwd);
  rmSync(fixture,{recursive:true,force:true});
  rmSync(home,{recursive:true,force:true});
}
console.log("tool-recovery-session: ok");
