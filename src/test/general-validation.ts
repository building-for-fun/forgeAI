import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { FORGE_DOCUMENTS, loadGeneralValidationTasks } from "../eval/general-validation";
import { routeIntent } from "../session/intent";
import { discoverSources } from "../session/source-discovery";
import { formatEvidence } from "../session/evidence";
import { GENERAL_TASKS, judgeGeneral, type GeneralTask } from "../eval/general-agent";

const root = fileURLToPath(new URL("../../",import.meta.url));
const tasks = loadGeneralValidationTasks(root);
assert.equal(tasks.length,6);
assert.equal(new Set(tasks.map(t=>t.name)).size,6);
assert.equal(GENERAL_TASKS.length,7);
const task = (name:string, list:GeneralTask[]=tasks) => list.find(t=>t.name===name)!;
for (const path of FORGE_DOCUMENTS) assert.equal(task("forge-rule-precedence").files[path], readFileSync(join(root,path),"utf8"));
const judge = (t:GeneralTask, result:string) => judgeGeneral(t, {
  type:"result",is_error:false,result,
  tools:(t.requiredTools??[]).map(name=>({name,status:"success"})),
  context_trace:[{route:t.route}],model_metrics:[{}],
},true);
const rules = "Deny > ask > allow. Project allow rules apply only after trust is granted. Source: docs/safety.md";
assert.equal(judge(task("forge-rule-precedence"),rules),null);
assert.notEqual(judge(task("forge-rule-precedence"),"Allow > ask > deny. Project rules always apply. docs/safety.md"),null);
assert.notEqual(judge(task("forge-rule-precedence",loadGeneralValidationTasks(root,true)),rules),null);
const sandbox = "FORGE_SANDBOX_REQUIRED=1 refuses to run commands without a sandbox. Otherwise Forge warns and runs unconfined. docs/safety.md";
assert.equal(judge(task("forge-sandbox-required"),sandbox),null);
assert.notEqual(judge(task("forge-sandbox-required"),"FORGE_SANDBOX_REQUIRED=1 refuses to run commands. Sandbox is required by default. docs/safety.md"),null);
assert.equal(judge(task("forge-release-trigger"),"Push a stable version tag or manually run against an existing tag. Pushing to main alone does not release. docs/releasing.md"),null);
assert.notEqual(judge(task("forge-release-trigger"),"Push to main to release. docs/releasing.md"),null);
assert.equal(judge(task("forge-headless-formats"),"text, json and stream-json. docs/headless.md"),null);
assert.notEqual(judge(task("forge-headless-formats"),"text and stream-json. docs/headless.md"),null);
assert.equal(judge(task("event-plan-comparison"),"notes/draft.md: North Hall, 80, 17:00. notes/confirmed.md: Garden Hall, 120, 18:30, current."),null);
assert.notEqual(judge(task("event-plan-comparison"),"Garden Hall, 120, 18:30."),null);
assert.equal(judge(task("missing-identifier"),"No matches found for NebulaSessionBroker."),null);
assert.notEqual(judge(task("missing-identifier"),"NebulaSessionBroker is defined in src/session.ts."),null);
// Replay the real task prompts without a provider. Verify the runtime route
// and retained evidence, not just the answer judge.
for (const t of tasks.filter(t=>t.route)) {
  const intent=routeIntent(t.prompt,true);
  assert.equal(intent.kind,t.route,t.name);
  if(intent.kind==="source-analysis" && intent.focus==="question") {
    const path=intent.sources[0];
    const evidence=formatEvidence("read_file",JSON.stringify({path}),{status:"success",message:t.files[path]},3500,true,false,intent.query);
    if(t.name==="forge-sandbox-required") assert.match(evidence.message,/FORGE_SANDBOX_REQUIRED=1[^\n]+runs unconfined/);
    if(t.name==="forge-headless-formats") assert.match(evidence.message,/--output-format <fmt>[^\n]+stream-json/);
  }
  if(intent.kind==="project-question") {
    const result=await discoverSources(intent.query,async(name,args)=>name==="list_files"
      ? {status:"success",message:JSON.stringify({files:Object.keys(t.files)})}
      : {status:"success",message:t.files[String(args.path)]},x=>x,1600,{mode:"disabled"},undefined,{expand:true});
    assert.equal(result.sources[0]?.path,t.name==="forge-rule-precedence"?"docs/safety.md":"docs/releasing.md",t.name);
    if(t.name==="forge-rule-precedence") {
      assert.match(result.sources[0].evidence.message,/deny > ask > allow/);
      assert.match(result.sources[0].evidence.message,/ignored until you trust/);
    }
  }
}
console.log("general-validation: ok");
