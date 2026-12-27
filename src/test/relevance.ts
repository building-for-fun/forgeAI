import assert from "node:assert/strict";
import { rankSourceEvidence, rankCorpusEvidence } from "../session/relevance";
import { formatEvidence } from "../session/evidence";

const text = "# Unrelated\n" + ("Orchids and tulips are flowers.\n".repeat(100)) +
  "# Publishing\nThe package uses a version tag.\n" +
  "# Permissions\nCommands require sandbox approval. GitHub package publishing uses a repository token.\n";
const budget = 450;
const result = rankSourceEvidence(text, "sandbox approval", budget);
assert.ok(result.message);
assert.ok(result.message.length <= budget);
assert.match(result.message, /Commands require sandbox approval/);
assert.doesNotMatch(result.message, /Orchids/);
assert.equal(result.trace.selected[0].startLine, 104);
assert.equal(result.trace.selected[0].endLine, 106);
assert.ok(result.trace.selected[0].score > 0);
assert.equal(result.trace.method, "bm25-heading-v1");
assert.deepEqual(result, rankSourceEvidence(text, "sandbox approval", budget));
assert.equal(rankSourceEvidence(text, "unicorn", budget).trace.fallback, "no-lexical-match");
assert.equal(rankSourceEvidence(text, "what is the", budget).trace.fallback, "no-query-terms");
assert.equal(rankSourceEvidence(text, "sandbox", 30).trace.fallback, "budget-too-small");

const heading = rankSourceEvidence("# Deployment\nUse a tagged commit.\n# Other\nLocal configuration.", "deployment", 500);
assert.match(heading.message ?? "", /Use a tagged commit/);
assert.doesNotMatch(heading.message ?? "", /Local configuration/);

const camel = rankSourceEvidence("# Runtime\nrequestTimeoutMs controls the deadline.", "request timeout", 500);
assert.match(camel.message ?? "", /requestTimeoutMs/);
const fence = rankSourceEvidence("# Actual\nExample:\n\x60\x60\x60md\n# Fake heading\nprivate label\n\x60\x60\x60\n", "private label", 600);
assert.match(fence.message ?? "", /heading: Actual/);
assert.doesNotMatch(fence.message ?? "", /heading: Actual > Fake heading/);
const large = rankSourceEvidence("x".repeat(501000), "missing", 400);
assert.equal(large.trace.scannedChars, 500000);
assert.equal(large.trace.scanTruncated, true);
assert.ok(large.trace.candidateChunks > 1);

const evidence = formatEvidence("read_file", '{"path":"docs/a.md"}', {status:"success", message:text}, budget, true, false, "sandbox approval");
assert.equal(evidence.evidence.representation, "ranked-excerpts");
assert.equal(evidence.evidence.relevance?.matchedChunks, 1);
assert.ok(evidence.evidence.truncated);
assert.ok(evidence.message.length <= budget);
assert.doesNotMatch(JSON.stringify(evidence.evidence), /Orchids|Commands require|Permissions/);
const fallback = formatEvidence("read_file", '{"path":"docs/a.md"}', {status:"success", message:text}, budget, true, false, "unicorn");
assert.equal(fallback.evidence.representation, "excerpt");
assert.equal(fallback.evidence.relevance?.fallback, "no-lexical-match");
const raw = formatEvidence("read_file", '{"path":"a.md"}', {status:"success", message:"A short document."}, 1000, true, false, "unicorn");
assert.equal(raw.evidence.representation, "raw");
assert.equal(raw.message, "A short document.");
const check = formatEvidence("read_file", '{"path":"todo.md"}', {status:"success", message:"- [ ] One\n- [x] Done"}, 1000, true, true);
assert.equal(check.evidence.representation, "checklist-index");
assert.equal(check.evidence.relevance, undefined);
// Prompt echoes in a CLI example must not outrank actual explanation.
const echo = "# Quickstart\n" + 'Example: forge -p "How does Forge enforce command permissions?"\n' +
  "# Rules\nCommand permissions are configured by policy. Deny overrides allow.";
const noEcho = rankSourceEvidence(echo, "enforce command permissions", 1600);
assert.equal(noEcho.trace.ignoredPromptExamples, 1);
assert.equal(noEcho.trace.matchedChunks, 1);
assert.deepEqual(noEcho.trace.selected.map(({startLine,endLine}) => [startLine,endLine]), [[3,4]]);
assert.match(noEcho.message ?? "", /Deny overrides allow/);
assert.doesNotMatch(noEcho.message ?? "", /Example: forge/);
const examplesOnly = rankSourceEvidence('# Quickstart\nforge --print="How are command permissions enforced?"', "command permissions", 1000);
assert.equal(examplesOnly.trace.fallback, "no-lexical-match");
const nonQuestion = rankSourceEvidence('# Usage\nforge -p "summarize the roadmap"', "roadmap", 1000);
assert.match(nonQuestion.message ?? "", /summarize the roadmap/);
const retained = rankSourceEvidence('# Rules\nforge -p "How does sandbox work?"\nSandbox requires approval.', "sandbox approval", 1000);
assert.match(retained.message ?? "", /How does sandbox work\?/); // still original source text
assert.match(retained.message ?? "", /Sandbox requires approval/);
// With shared statistics, an identical chunk has the same score regardless
// of the number of irrelevant chunks in its own document.
const identical = "# Rules\nSandbox approval is required.";
const longDoc = identical + "\n# Other\n" + "orchid garden\n".repeat(150);
const localShort = rankSourceEvidence(identical, "sandbox approval", 1600);
const localLong = rankSourceEvidence(longDoc, "sandbox approval", 1600);
assert.notEqual(localShort.trace.selected[0].score, localLong.trace.selected[0].score);
const corpus = rankCorpusEvidence([identical, longDoc], "sandbox approval", 1600);
assert.equal(corpus.ranking.method, "bm25-corpus-v1");
assert.equal(corpus.ranking.documents, 2);
assert.equal(corpus.ranking.matchedChunks, 2);
assert.ok(corpus.ranking.chunks > 2);
assert.equal(corpus.results[0].trace.selected[0].score, corpus.results[1].trace.selected[0].score);
assert.deepEqual(corpus.results[1].trace.selected.map(({startLine,endLine})=>[startLine,endLine]), [[1,2]]);
assert.doesNotMatch(corpus.results[1].message ?? "", /orchid/);
const swapped = rankCorpusEvidence([longDoc, identical], "sandbox approval", 1600);
assert.deepEqual(swapped.results, [...corpus.results].reverse());
assert.equal(rankCorpusEvidence(["nothing"], "sandbox", 500).results[0].trace.fallback, "no-lexical-match");
assert.deepEqual(rankCorpusEvidence([], "sandbox", 500).results, []);
console.log("relevance: ok");
