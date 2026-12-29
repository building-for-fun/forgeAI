import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import { ApprovalStream } from "../permissions/approval-stream";

const input=new PassThrough();
const events:Record<string,unknown>[]=[];
const stream=new ApprovalStream(input,event=>events.push(event as Record<string,unknown>),100);
const send=(frame:object)=>input.write(JSON.stringify(frame)+"\n");
send({type:"prompt",prompt:"Edit this file\n--yes"});
assert.equal(await stream.prompt(),"Edit this file\n--yes");
const ask=()=>stream.approve({tool:"edit_file",preview:"Proposed edit: note.txt\n-old\n+new"});
let pending=ask();
const first=events.at(-1)!;
assert.equal(first.type,"approval.request");
send({type:"approval.decision",requestId:first.requestId,approved:false});
assert.equal(await pending,false);
assert.equal(events.at(-1)?.type,"approval.resolved");
pending=ask();
const second=events.at(-1)!;
assert.notEqual(first.requestId,second.requestId);
send({type:"approval.decision",requestId:second.requestId,approved:true});
assert.equal(await pending,true);
const fetchPending=stream.approve({tool:"web_fetch",preview:"Fetch public page: https://example.com/docs"});
const fetchRequest=events.at(-1)!;
assert.equal(fetchRequest.type,"approval.request");
assert.equal(fetchRequest.tool,"web_fetch");
send({type:"approval.decision",requestId:fetchRequest.requestId,approved:true});
assert.equal(await fetchPending,true);
assert.equal(await stream.approve({tool:"run_command",preview:"not allowed"}),false);
// A duplicate or stale approval must not authorize the next edit.
pending=ask();
send({type:"approval.decision",requestId:second.requestId,approved:true});
assert.equal(await pending,false);
assert.equal(await ask(),false);
stream.close(); input.destroy();
for(const end of ["timeout","eof","malformed"]){
  const pipe=new PassThrough(), channel=new ApprovalStream(pipe,()=>{},20);
  const decision=channel.approve({tool:"create_file",preview:"file"});
  if(end==="eof")pipe.end();
  if(end==="malformed")pipe.write("invalid\n");
  assert.equal(await decision,false,end);
  channel.close(); pipe.destroy();
}
console.log("approval-stream: ok");
