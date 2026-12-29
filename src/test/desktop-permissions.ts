import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PermissionManager } from "../permissions/manager";
import { ProjectTrust } from "../permissions/trust";
import type { ForgeTool } from "../tools/types";

const cwd=process.cwd(), home=mkdtempSync(join(tmpdir(),"forge-desktop-permission-"));
const prevHome=process.env.FORGE_HOME;
process.env.FORGE_HOME=home;
process.chdir(home);
try {
  writeFileSync(join(home,"settings.json"),JSON.stringify({permissions:{allow:["Edit(allowed.txt)"],ask:["Edit(review.txt)"],deny:["Edit(blocked.txt)"]}}));
  const trust=new ProjectTrust(home);
  let prompts=0, allow=false;
  const manager=new PermissionManager(async()=>{prompts++;return allow;},trust);
  const edit: ForgeTool = {
    name: "edit_file",
    access: "write",
    definition: { type: "function", function: { name: "edit_file" } },
    validate: () => null,
    run: async () => { throw new Error("Permission test must not execute a tool"); },
    preview: () => "diff",
  };
  const authorize=(path:string)=>manager.authorizeDetailed(edit,{path});
  const fetch: ForgeTool = {
    name: "web_fetch",
    access: "write",
    definition: { type: "function", function: { name: "web_fetch" } },
    validate: () => null,
    run: async () => { throw new Error("Permission test must not execute a tool"); },
    permissionKey: () => "web_fetch:example.com",
    preview: () => "Fetch public page: https://example.com/docs",
  };
  manager.setWritePolicy("auto");
  assert.equal((await authorize("normal.txt")).allowed,false); // untrusted fallback
  assert.equal(prompts,1);
  trust.trust();
  assert.equal((await authorize("normal.txt")).via,"auto");
  assert.equal((await authorize("blocked.txt")).via,"rule-deny");
  assert.equal((await authorize("review.txt")).via,"user-deny");
  assert.equal(prompts,2);
  allow=true;
  assert.equal((await authorize("review.txt")).via,"user");
  manager.setWritePolicy("review");
  allow=false;
  trust.addGrant("edit_file");
  manager.setYolo(true);
  assert.equal((await authorize("allowed.txt")).via,"user-deny");
  assert.equal((await authorize("normal.txt")).via,"user-deny");
  assert.equal((await authorize("blocked.txt")).via,"rule-deny");
  assert.equal((await manager.authorizeDetailed({...edit,name:"run_command"},{command:"npm test"})).via,"policy-deny");
  assert.equal((await manager.authorizeDetailed({...edit,access:"execute"},{path:"normal.txt"})).via,"policy-deny");
  allow=true;
  assert.equal((await manager.authorizeDetailed(fetch,{url:"https://example.com/docs"})).via,"user");
  manager.setWritePolicy("auto");
  assert.equal((await manager.authorizeDetailed(fetch,{url:"https://example.com/docs"})).via,"policy-deny");
  assert.equal(prompts,6);
  manager.setWritePolicy(undefined);
  assert.equal((await authorize("allowed.txt")).via,"rule-allow");
} finally {
  process.chdir(cwd);
  if(prevHome===undefined) delete process.env.FORGE_HOME; else process.env.FORGE_HOME=prevHome;
  rmSync(home,{recursive:true,force:true});
}
console.log("desktop-permissions: ok");
