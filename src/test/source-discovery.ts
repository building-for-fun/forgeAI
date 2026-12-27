import assert from "node:assert/strict";
import { discoverSources, DISCOVERY_MAX_BYTES } from "../session/source-discovery";
const files: Record<string,string> = {
  "docs/safety.md": "# Command permissions\nCommands need approval. Permission rules enforce command permissions.",
  "docs/notes.md": "# Flowers\nThe command starts a garden timer. Orchids grow in gardens.",
  "AGENTS.md": "command permissions private prompt",
  ".hidden/notes.md": "command permissions secret",
  "../unsafe.md": "command permissions secret",
  "src/safety.ts": "command permissions implementation",
};
const accessed: string[] = [];
const found = await discoverSources("How does enforce command permissions", async (name,args) => {
  if (name === "list_files") return { status:"success", message:JSON.stringify({files:Object.keys(files),truncated:false}) };
  assert.equal(args.maxBytes, DISCOVERY_MAX_BYTES);
  accessed.push(String(args.path));
  return {status:"success",message:files[String(args.path)]};
}, x => x, 1000);
assert.deepEqual(accessed, ["docs/notes.md","docs/safety.md"]);
assert.deepEqual(found.sources.map(s=>s.path),["docs/safety.md"]);
assert.equal(found.trace.matchedFiles,2);
assert.equal(found.trace.ranking.method, "bm25-corpus-v1");
assert.equal(found.trace.ranking.documents,2);
assert.equal(found.sources[0].evidence.evidence.relevance?.method,"bm25-corpus-v1");
assert.doesNotMatch(JSON.stringify(found.sources),/Orchids|private prompt|secret/);
const many = await discoverSources("sandbox", async (name) => name === "list_files" ?
  {status:"success",message:JSON.stringify({files:Array.from({length:20},(_,i)=>"docs/"+i+".md"),truncated:true})} :
  {status:"success",message:"# Sandbox\nUse sandbox approval."}, x=>x, 500);
assert.equal(many.trace.attemptedReads,8);
assert.equal(many.trace.listingTruncated,true);
assert.equal(many.sources.length,3);
const denied = await discoverSources("sandbox", async (name) => name === "list_files" ?
  {status:"success",message:JSON.stringify({files:["a.md","b.md"]})} :
  {status:"rejected",message:"Denied"},x=>x,500);
assert.equal(denied.trace.attemptedReads,1);
assert.equal(denied.sources.length,0);
assert.match(denied.error??"",/rejected/);
const exampleDocs: Record<string,string> = {
  "docs/headless.md": '# Quickstart\nforge --profile general -p "How does Forge enforce command permissions?"\n# Permissions\nWrites are denied by default.',
  "docs/safety.md": "# Rules\nCommand permissions are configured by policy. Deny overrides allow.",
};
const ranked = await discoverSources("How does enforce command permissions", async (name,args) => name === "list_files" ?
  {status:"success",message:JSON.stringify({files:Object.keys(exampleDocs)})} :
  {status:"success",message:exampleDocs[String(args.path)]}, x=>x,1600);
assert.deepEqual(ranked.trace.selected.map(source=>source.path), ["docs/safety.md"]);
assert.equal(ranked.trace.ignoredPromptExamples,1);
assert.doesNotMatch(JSON.stringify(ranked.sources), /How does Forge enforce/);
// A filename match must not override stronger corpus evidence for equal coverage.
const priorityDocs: Record<string,string> = {
  "docs/sandbox.md": "# Other\nThe term sandbox is referenced once in a long unrelated passage. " + "orchid garden ".repeat(30),
  "docs/rules.md": "# Sandbox\nSandbox sandbox sandbox.",
};
const priorityResult = await discoverSources("sandbox", async (name,args) => name === "list_files" ?
  {status:"success",message:JSON.stringify({files:Object.keys(priorityDocs)})} :
  {status:"success",message:priorityDocs[String(args.path)]}, x=>x,1600);
assert.equal(priorityResult.sources[0].path,"docs/rules.md");
assert.ok(priorityResult.sources[0].score > priorityResult.sources[1].score);
console.log("source-discovery: ok");
