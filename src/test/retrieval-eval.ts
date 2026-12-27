import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { evaluateRetrieval } from "../eval/retrieval";
import { documents, retrievalCases } from "../eval/retrieval-fixtures";

const report = await evaluateRetrieval();
const baseline = JSON.parse(await readFile(new URL("../../docs/retrieval-baseline.json", import.meta.url), "utf8")) as typeof report;
assert.deepEqual(await evaluateRetrieval(), report, "Retrieval results must be deterministic");
assert.equal(report.version, baseline.version);
assert.equal(report.metrics.cases, baseline.metrics.cases);
assert.deepEqual(report.results.map(r => r.id), baseline.results.map(r => r.id));
assert.equal(new Set(retrievalCases.map(c => c.id)).size, retrievalCases.length);
for (const task of retrievalCases) {
  for (const passage of task.expected) assert.ok(documents[passage.path]?.includes(passage.text), task.id);
  assert.equal(task.expected.length === 0, Boolean(task.expectedAbstention), task.id);
}
for (const metric of ["hitAt1", "recallAt3", "mrr", "passageRecall", "abstentionAccuracy"] as const) {
  assert.ok(report.metrics[metric] !== null && baseline.metrics[metric] !== null);
  assert.ok(report.metrics[metric]! >= baseline.metrics[metric]!, metric + " regressed");
}
for (const result of report.results) {
  assert.ok(result.reads <= 8);
  assert.ok(result.selected.length <= 3);
  assert.ok(result.readPaths.every(path => path.startsWith("docs/")));
  const previous = baseline.results.find(r => r.id === result.id);
  if (previous?.passed) assert.ok(result.passed, result.id + " regressed");
}
const denied = report.results.find(r => r.id === "denied-read")!;
assert.equal(denied.abstentionCorrect, true);
assert.equal(denied.readPaths.at(-1), "docs/safety.md");
assert.deepEqual(denied.selected, []);
// A correct document with missing passage evidence is not a successful retrieval.
const clipped = await evaluateRetrieval([{ id: "missing-passage", query: "alpha", expected: [
  { path: "docs/test.md", text: "zebra answer" },
] }], { "docs/test.md": "# Alpha\nalpha answer\n# Unrelated\nzebra answer" });
assert.equal(clipped.metrics.hitAt1, 1);
assert.equal(clipped.metrics.passageRecall, 0);
assert.equal(clipped.metrics.passed, 0);
assert.equal(clipped.metrics.abstentionAccuracy, null);
const empty = await evaluateRetrieval([], {});
assert.equal(empty.metrics.hitAt1, null);
assert.equal(empty.metrics.passageRecall, null);
console.log("retrieval-eval: ok");
