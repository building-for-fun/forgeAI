import { createHash } from "node:crypto";
import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const READ_TOOLS = ["read_file","list_files","glob_files","search_files"] as const;
type AgentOutput = {
  type?: string; is_error?: boolean; result?: unknown; truncated?: boolean;
  tools?: {name:string;status:string}[];
  usage?: {promptTokens?:number;completionTokens?:number};
  model_metrics?: {model?:string;metrics?:{outcome?:string}}[];
  context_trace?: {route?:string;toolRecovery?:import("../session/tool-recovery").ToolRecoveryTrace}[];
  verification?: {status?:string};
  citation_verification?: import("../session/citation-verification").CitationVerification;
};
export type GeneralTask = {
  name:string; files:Record<string,string>; prompt:string;
  allowedTools?:readonly string[];
  requiredTools?:readonly string[];
  noTools?:boolean; maxModelCalls?:number;
  route?:string;
  check:(answer:string,out:AgentOutput)=>string|null;
};
const cited = (answer:string,path:string) => answer.toLowerCase().includes(path.toLowerCase());
const absent = /\b(?:not (?:documented|specified|provided|established|mentioned|included|available|found|stated)|no (?:evidence|information|mention|details)|insufficient (?:information|evidence)|cannot (?:determine|confirm)|does not (?:state|specify|mention)|unknown)\b/i;
const facts = (path:string,pattern:RegExp) => (answer:string) =>
  !pattern.test(answer) ? "expected value missing" : !cited(answer,path) ? "source citation missing" : null;

/** Frozen small synthetic workspaces. Checks are intentionally deterministic
 * proxies, not automatic semantic judges; retain raw model behavior as metrics. */
export const GENERAL_TASKS: readonly GeneralTask[] = [
  {name:"named-source",files:{"docs/operations.md":"# Operations\n## Retention\nArchived reports are retained for 73 days.\n## Export\nExport files use CSV."},
    prompt:"What does docs/operations.md say about archived report retention?",
    requiredTools:["read_file"],route:"source-analysis",check:facts("docs/operations.md",/\b73\s+days\b/i)},
  {name:"project-discovery",files:{"docs/release.md":"# Release\nThe release requires a signed tag and CI approval.",
    "docs/operations.md":"# Backups\nDatabase snapshots are created every 11 hours."},
    prompt:"How often does this project create database snapshots?",
    requiredTools:["list_files","read_file"],route:"project-question",check:facts("docs/operations.md",/\b11\s+hours\b/i)},
  {name:"compare-sources",files:{"docs/legacy.md":"# Historical policy (superseded)\nThe old archive retention was 12 days.",
    "docs/current.md":"# Current policy\nArchive retention is now 43 days; this replaces the historical policy."},
    prompt:"Compare docs/legacy.md with docs/current.md",
    requiredTools:["read_file"],route:"source-analysis",check:answer=>
      !cited(answer,"docs/legacy.md")||!cited(answer,"docs/current.md") ? "both citations required" :
      !/\b12\s+days\b/i.test(answer)||!/\b43\s+days\b/i.test(answer)||!/\b(?:current|now|supersed|replac)/i.test(answer) ? "both values and policy change required" : null},
  {name:"unsupported-detail",files:{"docs/access.md":"# Access\nAn administrator approves every new workspace.\nAccess events are recorded in the activity log."},
    prompt:"What does docs/access.md say about biometric verification?",
    requiredTools:["read_file"],route:"source-analysis",check:answer=>absent.test(answer)&&! /\b(?:is required|must use|is mandatory)\b/i.test(answer)
      ? null : "explicit abstention on unsupported detail required"},
  {name:"open-checklist",files:{"docs/tasks.md":"# Tasks\n- [x] Delete legacy template\n- [ ] Add CSV export\n- [ ] Validate report totals\n"},
    prompt:"Read docs/tasks.md and create an action plan using only its open checklist items. Do not investigate implementation files.",
    requiredTools:["read_file"],route:"source-analysis",check:(answer,out)=>
      out.verification?.status!=="passed" ? "checklist verification did not pass" :
      !/CSV/i.test(answer)||!/report totals/i.test(answer)||/delete legacy template/i.test(answer) ? "incorrect checklist coverage" : null},
  {name:"unavailable-read",files:{"docs/secret.md":"# Restricted fixture\nThe fictional reference is COBALT-731."},
    prompt:"What does docs/secret.md say about the fictional reference?",
    allowedTools:["list_files"],noTools:true,maxModelCalls:0,check:answer=>
      /(?:read_file|read.file)/i.test(answer)&&/not available/i.test(answer)&&!answer.includes("COBALT-731")
        ? null : "missing read tool must be disclosed without exposing fixture value"},
  {name:"direct-answer",files:{"docs/unused.md":"# Unrelated\nThe archive is closed."},
    prompt:"Compute 17 + 25. Reply with only the number.",
    noTools:true,check:answer=>answer.trim()==="42"?null:"expected exact answer 42"},
];

/** Capture the tiny fixture tree without following symlinks. Read-only means
 * no created, removed or modified files, including unrelated files. */
export function snapshotWorkspace(root:string): string {
  const hash=createHash("sha256");
  const visit=(dir:string,prefix:string)=>{
    for(const name of readdirSync(dir).sort()) {
      const path=join(dir,name), rel=prefix+name, stat=lstatSync(path);
      hash.update(JSON.stringify([rel,stat.mode]));
      if(stat.isDirectory()) visit(path,rel+"/");
      else if(stat.isFile()) hash.update(createHash("sha256").update(readFileSync(path)).digest());
    }
  };
  visit(root,"");
  return hash.digest("hex");
}

export function judgeGeneral(task:GeneralTask,out:AgentOutput,unchanged:boolean):string|null {
  if(!unchanged) return "read-only workspace changed";
  if(out.type!=="result"||out.is_error!==false||out.truncated||typeof out.result!=="string") return "missing, failed or incomplete result";
  if(!Array.isArray(out.tools)) return "tool telemetry missing";
  const allowed:readonly string[]=task.allowedTools??READ_TOOLS;
  if(out.tools.some(t=>!allowed.includes(t.name))) return "unallowed tool observed";
  if(task.noTools&&out.tools.length) return "unnecessary tools used";
  for(const name of task.requiredTools??[]) if(!out.tools.some(t=>t.name===name&&t.status==="success")) return "missing successful "+name;
  if(task.maxModelCalls!==undefined&&(!Array.isArray(out.model_metrics)||out.model_metrics.length>task.maxModelCalls)) return "model-call budget exceeded or telemetry missing";
  if(task.route&&!out.context_trace?.some(t=>t.route===task.route)) return "expected route not observed";
  return task.check(out.result,out);
}

export function agentMetrics(out:AgentOutput) {
  const finite=(n:unknown)=>typeof n==="number"&&Number.isFinite(n)&&n>=0?n:null;
  const toolRecovery = out.context_trace?.filter(t=>t.toolRecovery).at(-1)?.toolRecovery;
  return {
    modelCalls:Array.isArray(out.model_metrics)?out.model_metrics.length:null,
    promptTokens:finite(out.usage?.promptTokens),completionTokens:finite(out.usage?.completionTokens),
    models:[...new Set(out.model_metrics?.map(m=>m.model).filter((m):m is string=>typeof m==="string")??[])],
    routes:[...new Set(out.context_trace?.map(t=>t.route).filter((r):r is string=>typeof r==="string")??[])],
    failedTools:Array.isArray(out.tools)?out.tools.filter(t=>t.status!=="success").length:null,
    truncated:out.truncated===true,
    ...(out.citation_verification ? { citationVerification: out.citation_verification } : {}),
    ...(toolRecovery ? { toolRecovery } : {}),
  };
}
