import assert from "node:assert/strict";
import { canonicalReadArgs, ReadRecovery, type ReadOutcome } from "../session/tool-recovery";
const failure: ReadOutcome = {name:"read_file",status:"error",message:"missing",loopBlocked:false};
const repeat: ReadOutcome = {...failure,loopBlocked:true};
const empty: ReadOutcome = {name:"glob_files",status:"success",message:'{"files":[],"truncated":false}',loopBlocked:false};
const good: ReadOutcome = {...failure,status:"success",message:"evidence"};
assert.equal(canonicalReadArgs("read_file",'{"path":"x", "startLine":1}'),canonicalReadArgs("read_file",'{"startLine":1,"path":"x"}'));
assert.equal(canonicalReadArgs("read_file","bad json"),"bad json");
assert.equal(canonicalReadArgs("edit_file",'{"b":2, "a":1}'),'{"b":2, "a":1}');
const recovery = new ReadRecovery();
recovery.observe([failure,empty]);
assert.equal(recovery.shouldFinalize(),false);
recovery.observe([repeat]);
assert.equal(recovery.shouldFinalize(),true);
assert.deepEqual(recovery.snapshot(true),{method:"read-progress-v1",consecutiveStalledBatches:2,failedReads:2,emptySearches:1,loopBlockedCalls:1,forcedFinal:true});
recovery.observe([failure,good]);
assert.equal(recovery.shouldFinalize(),false);
for (const outcome of [
  {...failure,name:"edit_file"},
  {...failure,status:"rejected"},
  {...empty,message:'{"files":[],"truncated":true}'},
  {...failure,name:"other_read"},
]) {
  recovery.observe([failure]);
  recovery.observe([outcome]);
  assert.equal(recovery.shouldFinalize(),false);
}
recovery.observe([{...empty,name:"search_files",message:"No matches found (fixed-string search)"}]);
recovery.observe([empty]);
assert.equal(recovery.shouldFinalize(),true);
console.log("tool-recovery: ok");
