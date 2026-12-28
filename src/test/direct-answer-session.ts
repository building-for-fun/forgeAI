import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ContextTrace } from "../session/evidence";

const cwd=process.cwd(), fixture=mkdtempSync(join(tmpdir(),"forge-chat-")), home=mkdtempSync(join(tmpdir(),"forge-chat-home-"));
process.env.FORGE_HOME=home;
process.env.FORGE_NUM_CTX="8192";
process.env.LLM_MODEL="fake";
delete process.env.FORGE_TASK_PLANNING;
process.chdir(fixture);
writeFileSync("notes.md","Do not read this during chat only.");
const traces:ContextTrace[]=[];
const payloads:{messages:{role:string;content:string}[];tools?:unknown[]}[]=[];
const server=createServer((req,res)=>{
  if (!req.url?.endsWith("/chat/completions")) { req.resume(); res.end("{}"); return; }
  let body="";
  req.on("data",chunk=>{body+=chunk;});
  req.on("end",()=>{
    payloads.push(JSON.parse(body));
    const chunk=(delta:object,finish:string|null=null)=>"data: "+JSON.stringify({
      id:"direct",object:"chat.completion.chunk",created:0,model:"fake",
      choices:[{index:0,delta,finish_reason:finish}],
    })+"\n\n";
    res.writeHead(200,{"content-type":"text/event-stream"});
    res.write(chunk({content:"| Language | Types |\n|---|---|\n| TypeScript | Static |"}));
    // Even an unsolicited tool call cannot run with an empty allowlist.
    res.write(chunk({tool_calls:[{index:0,id:"call_1",type:"function",function:{name:"read_file",arguments:'{"path":"notes.md"}'}}]},"stop"));
    res.end("data: [DONE]\n\n");
  });
});
await new Promise<void>(resolve=>server.listen(0,resolve));
process.env.LLM_BASE_URL="http://127.0.0.1:"+(server.address() as {port:number}).port+"/v1";
try {
  const { createAgentSession }=await import("../agent");
  const tools:string[]=[];
  const session=createAgentSession({profile:"general",maxTurns:1,allowedTools:[],onEvent:event=>{
    if(event.type==="context.selected") traces.push(event.trace);
    if(event.type==="tool.started") tools.push(event.name);
  }});
  assert.match(await session.send("Compare JavaScript and TypeScript in a Markdown table."),/\| Language \| Types \|/);
  await session.send("What does notes.md say about chat?");
  assert.equal(payloads.length,2);
  assert.equal(traces.length,2);
  assert.ok(traces.every(t=>t.route==="direct-answer" && t.taskPlan?.reason==="empty-tool-allowlist"));
  assert.ok(payloads.every(p=>!p.tools?.length));
  assert.deepEqual(tools,[]);
  for(const p of payloads) {
    const last=p.messages.at(-1)?.content??"";
    assert.match(last,/requested answer, table, or code itself/);
    assert.doesNotMatch(last,/Summarize what was done/);
  }
  assert.ok(payloads[1].messages.some(m=>m.content.includes("Compare JavaScript and TypeScript")));
} finally {
  server.close();
  process.chdir(cwd);
  rmSync(fixture,{recursive:true,force:true});
  rmSync(home,{recursive:true,force:true});
}
console.log("direct-answer-session: ok");
