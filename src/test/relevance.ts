import assert from "node:assert/strict";
import { rankSourceEvidence } from "../session/relevance";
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
console.log("relevance: ok");
