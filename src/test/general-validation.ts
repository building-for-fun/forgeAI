import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { FORGE_DOCUMENTS, loadGeneralValidationTasks } from "../eval/general-validation";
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
console.log("general-validation: ok");
