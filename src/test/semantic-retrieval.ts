import assert from "node:assert/strict";
import { discoverSources } from "../session/source-discovery";
import { rankSemanticEvidence } from "../session/relevance";
import { cosine, semanticFromEnv, unitVectors, SEMANTIC_BATCH, SEMANTIC_MAX_CHUNKS, type SemanticOptions } from "../session/semantic";
import { evaluateRetrieval } from "../eval/retrieval";
import { documents, retrievalCases } from "../eval/retrieval-fixtures";

const inputsSeen: string[] = [];
const rolesSeen: string[] = [];
const options: SemanticOptions = {
  minScore: 0.8, timeoutMs: 1000,
  // Deliberately synthetic vectors to test wiring, not embedding accuracy.
  async embed(inputs, _signal, role) {
    rolesSeen.push(role);
    assert.ok(inputs.length <= SEMANTIC_BATCH);
    inputsSeen.push(...inputs);
    return inputs.map(text => /record of mutations|audit log/i.test(text) ? [1,0] : [0,1]);
  },
};
const sourceDocs: Record<string, string> = {
  "docs/safety.md": "# Safety\n## Audit\nEvery write-class tool invocation is recorded in the audit log.\nSECRET_VALUE",
  "docs/garden.md": "# Gardening\nOrchids require light.",
  "docs/example.md": '# Examples\nforge -p "Where is the record of mutations kept?"',
  ".private/secret.md": "# Audit\nprivate document",
};
const execute = async (name: "list_files" | "read_file", args: Record<string,string|number>) => name === "list_files"
  ? { status: "success" as const, message: JSON.stringify({ files: Object.keys(sourceDocs) }) }
  : { status: "success" as const, message: sourceDocs[String(args.path)] };
const redact = (text: string) => text.replaceAll("SECRET_VALUE", "[REDACTED]");
const found = await discoverSources("Where is the record of mutations kept?", execute, redact, 1600, { mode: "disabled" }, options);
assert.equal(found.trace.semantic?.status, "matched");
assert.equal(rolesSeen[0], "query");
assert.ok(rolesSeen.slice(1).every(role => role === "document"));
assert.equal(found.trace.semantic?.bestScore, 1);
assert.equal(found.trace.semantic?.topCandidates?.[0].sourcePath, "docs/safety.md");
assert.equal(found.trace.semantic?.topCandidates?.[0].startLine, 2);
assert.ok(!JSON.stringify(found.trace.semantic).includes("audit log"));
assert.deepEqual(found.sources.map(source => source.path), ["docs/safety.md"]);
assert.equal(found.sources[0].evidence.evidence.relevance?.method, "cosine-fallback-v1");
assert.match(found.sources[0].evidence.message, /\[Lines 2-4/);
assert.match(found.sources[0].evidence.message, /audit log/);
assert.ok(!inputsSeen.slice(1).some(text => /record of mutations|SECRET_VALUE|private document/.test(text)));
const before = inputsSeen.length;
const lexical = await discoverSources("audit log", execute, redact, 1600, { mode: "disabled" }, options);
assert.equal(lexical.trace.semantic?.status, "skipped-lexical");
assert.equal(inputsSeen.length, before);
const denied = await discoverSources("record of mutations", async (name,args) => name === "read_file" ?
  { status: "rejected", message: "Denied" } : execute(name,args), redact, 1600, { mode: "disabled" }, options);
assert.equal(denied.sources.length, 0);
assert.equal(inputsSeen.length, before);
assert.match(denied.error ?? "", /rejected/);
const invalid = await discoverSources("record of mutations", execute, redact, 1600, { mode: "disabled" },
  { ...options, embed: async () => [[NaN,1]] });
assert.equal(invalid.trace.semantic?.status, "failed");
assert.equal(invalid.trace.semantic?.topCandidates, undefined);
assert.equal(invalid.sources.length, 0);
const noMatch = await rankSemanticEvidence(["# Test\ncontent"], "query", 1600, {
  ...options, embed: async inputs => inputs.map(text => text === "query" ? [1,0] : [0,1]),
});
assert.equal(noMatch.trace.status, "no-match");
assert.equal(noMatch.trace.bestScore, 0);
assert.deepEqual(noMatch.trace.topCandidates, [{documentIndex:0,startLine:1,endLine:2,score:0}]);
assert.equal(noMatch.results[0].message, undefined);
const negative = await evaluateRetrieval(retrievalCases.filter(task => task.id === "unanswerable"), documents,
  { ...options, embed: async () => { throw new Error("offline"); } });
assert.equal(negative.metrics.abstentionAccuracy, 0);
const tooMany = await rankSemanticEvidence(Array.from({length: 8}, () =>
  Array.from({length: 20}, (_,i) => "# Section " + i + "\nTest content").join("\n")), "query", 1600, options);
assert.equal(tooMany.trace.embeddedChunks, SEMANTIC_MAX_CHUNKS);
assert.equal(tooMany.trace.capped, true);
assert.equal(tooMany.trace.topCandidates?.length, 5);
assert.deepEqual(unitVectors([[3,4]],1), [[0.6,0.8]]);
assert.equal(cosine([1,0], [0,1]), 0);
assert.throws(() => unitVectors([[0,0]],1));
assert.throws(() => unitVectors([[1],[1,2]],2));
assert.throws(() => cosine([1], [0,1]));
const aborted = new AbortController();
aborted.abort();
await assert.rejects(rankSemanticEvidence(["# Test\ncontent"], "query", 1600, {...options, signal: aborted.signal}));
assert.equal(semanticFromEnv(undefined, {}), undefined);
for (const mode of ["off", "OFF", "0", "false"]) {
  assert.equal(semanticFromEnv(undefined, {FORGE_SEMANTIC:"1",FORGE_REDACT:mode}), undefined);
}
let requested = 0;
const client = semanticFromEnv(undefined, {FORGE_SEMANTIC:"1",LLM_BASE_URL:"https://example.com/v1",LLM_API_KEY:"secret"}, async (url, init) => {
  requested++;
  assert.equal(url, "http://127.0.0.1:11434/api/embed");
  assert.equal(init?.redirect, "error");
  assert.equal(init?.method, "POST");
  assert.deepEqual(init?.headers, {"Content-Type":"application/json"});
  assert.deepEqual(JSON.parse(String(init?.body)), { model:"all-minilm",input:["hi"],truncate:false,keep_alive:"30s" });
  return new Response(JSON.stringify({embeddings:[[1,0]]}));
});
assert.deepEqual(await client!.embed(["hi"], AbortSignal.timeout(1000), "query"), [[1,0]]);
const bad = semanticFromEnv(undefined, {FORGE_SEMANTIC:"1",FORGE_EMBED_MODEL:"remote:cloud"}, async () => { throw new Error("unexpected request"); });
await assert.rejects(bad!.embed(["hi"], AbortSignal.timeout(1000), "query"), /Invalid local embedding configuration/);
assert.equal(requested, 1);
for (const [model, query, doc] of [
  ["nomic-embed-text:latest", "search_query: hi", "search_document: hi"],
  ["embeddinggemma", "task: search result | query: hi", "title: none | text: hi"],
  ["all-minilm:22m", "hi", "hi"],
]) {
  const expected = [query, doc];
  const local = semanticFromEnv(undefined, {FORGE_SEMANTIC:"1",FORGE_EMBED_MODEL:model}, async (_url, init) => {
    assert.deepEqual(JSON.parse(String(init?.body)).input, [expected.shift()]);
    return new Response(JSON.stringify({embeddings:[[1,0]]}));
  })!;
  await local.embed(["hi"], AbortSignal.timeout(1000), "query");
  // A singleton document batch must not be mistaken for a query.
  await local.embed(["hi"], AbortSignal.timeout(1000), "document");
  assert.equal(expected.length, 0);
}
// The evaluator can exercise real discovery with injected deterministic embeddings.
const fixture = await evaluateRetrieval(retrievalCases.filter(task => task.id === "semantic-gap"), documents, options);
assert.equal(fixture.metrics.passed, 1);
console.log("semantic-retrieval: ok (mock vectors; no live model)");
