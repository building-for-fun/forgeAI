import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openLexicalIndex } from "../session/lexical-index";
import { rankSourceEvidence, rankCorpusEvidence } from "../session/relevance";
import { discoverSources } from "../session/source-discovery";

const fixture = mkdtempSync(join(tmpdir(), "forge-lexical-index-"));
const home = join(fixture, "home"), root = join(fixture, "project"), other = join(fixture, "other");
mkdirSync(root); mkdirSync(other);
const originalIndex = process.env.FORGE_INDEX, originalRedact = process.env.FORGE_REDACT;
const query = "sandbox approval";
const text = "# Safety\nCommands require sandbox approval. uniqueprivateword.";
try {
  process.env.FORGE_INDEX = "0";
  assert.equal((await openLexicalIndex(root, home)).mode, "disabled");
  process.env.FORGE_INDEX = "1";
  process.env.FORGE_REDACT = "off";
  assert.equal((await openLexicalIndex(root, home)).mode, "disabled");
  process.env.FORGE_REDACT = "strict";
  let supported = true;
  try { await import("node:sqlite"); } catch { supported = false; }
  const first = await openLexicalIndex(root, home);
  if (!supported) {
    assert.equal(first.mode, "unavailable");
    console.log("lexical-index: SQLite unavailable; graceful fallback ok");
  } else {
    assert.equal(first.mode, "sqlite");
    assert.ok(first.index);
    const baseline = rankSourceEvidence(text, query, 1600);
    try {
      const cold = rankSourceEvidence(text, query, 1600, first.index);
      assert.equal(cold.trace.indexStatus, "stored");
      assert.equal(cold.message, baseline.message);
      assert.deepEqual(cold.trace.selected, baseline.trace.selected);
    } finally { first.index.close(); }
    const paths = readdirSync(join(home, "index"));
    assert.equal(paths.length, 1);
    const contents = readFileSync(join(home, "index", paths[0]));
    assert.equal(contents.includes(Buffer.from("uniqueprivateword")), false);
    assert.equal(contents.includes(Buffer.from("Commands require sandbox approval")), false);

    const warm = await openLexicalIndex(root, home);
    assert.ok(warm.index);
    try {
      const cached = rankSourceEvidence(text, "require commands", 1600, warm.index);
      assert.equal(cached.trace.indexStatus, "hit"); // query-independent reuse after reopen
      assert.deepEqual(cached.trace.selected, rankSourceEvidence(text, "require commands", 1600).trace.selected);
      const changed = rankSourceEvidence(text + "\nNew safety rule.", query, 1600, warm.index);
      assert.equal(changed.trace.indexStatus, "stored");
      assert.match(changed.message ?? "", /New safety rule/);
      assert.equal(rankSourceEvidence(text, query, 500, warm.index).trace.indexStatus, "stored"); // chunk size invalidation
      let reads = 0;
      const result = await discoverSources(query, async (name) => {
        if (name === "list_files") return {status:"success",message:JSON.stringify({files:["safety.md"]})};
        reads++;
        return {status:"success",message:text};
      }, x=>x, 1600, warm);
      assert.equal(reads, 1);
      assert.equal(result.trace.index.hits, 1);
      const corpusTexts = [text, "# Other\nSandbox guidance."];
      const uncachedCorpus = rankCorpusEvidence(corpusTexts, query, 1600);
      const indexedCorpus = rankCorpusEvidence(corpusTexts, query, 1600, warm.index);
      assert.equal(indexedCorpus.results[0].trace.indexStatus, "hit");
      assert.equal(indexedCorpus.results[1].trace.indexStatus, "stored");
      assert.deepEqual(indexedCorpus.results.map(r=>r.trace.selected),uncachedCorpus.results.map(r=>r.trace.selected));
      assert.deepEqual(indexedCorpus.results.map(r=>r.message),uncachedCorpus.results.map(r=>r.message));
      const denied = await discoverSources(query, async (name) => name === "list_files"
        ? {status:"success",message:JSON.stringify({files:["safety.md"]})}
        : {status:"rejected",message:"Denied"}, x=>x, 1600, warm);
      assert.equal(denied.sources.length, 0);
      assert.equal(denied.trace.index.hits, 0);
      const deleted = await discoverSources(query, async () => ({status:"success",message:JSON.stringify({files:[]})}), x=>x,1600,warm);
      assert.equal(deleted.sources.length,0);
      assert.equal(deleted.trace.index.hits,0);
    } finally { warm.index.close(); }
    const isolated = await openLexicalIndex(other, home);
    assert.ok(isolated.index);
    try {
      assert.equal(rankSourceEvidence(text, query, 1600, isolated.index).trace.indexStatus, "stored");
    } finally { isolated.index.close(); }
    // Corrupt database must never prevent ordinary discovery/ranking.
    writeFileSync(join(home,"index",paths[0]),"not a SQLite database");
    assert.equal((await openLexicalIndex(root, home)).mode,"unavailable");
    console.log("lexical-index: ok");
  }
} finally {
  if (originalIndex === undefined) delete process.env.FORGE_INDEX; else process.env.FORGE_INDEX = originalIndex;
  if (originalRedact === undefined) delete process.env.FORGE_REDACT; else process.env.FORGE_REDACT = originalRedact;
  rmSync(fixture,{recursive:true,force:true});
}
