import assert from "node:assert/strict";
import { guardModelRequest, modelDeadlineMs } from "../session/model-request";

assert.equal(modelDeadlineMs("90000"), 90000);
assert.equal(modelDeadlineMs("0"), 600000);
assert.equal(modelDeadlineMs("invalid"), 600000);

const progress: boolean[] = [];
const guard = guardModelRequest(undefined, 100, (_elapsed, receiving) => progress.push(receiving), 5);
try {
  guard.receivedChunk();
  await new Promise(resolve => setTimeout(resolve, 150));
  assert.ok(guard.signal.aborted);
  assert.equal(guard.outcome(false), "deadline");
  assert.throws(() => guard.signal.throwIfAborted(), /Model response exceeded/);
  assert.ok(progress.includes(true));
} finally {
  guard.close();
}
const parent = new AbortController();
const cancelled = guardModelRequest(parent.signal, 10000, () => {});
try {
  parent.abort(new Error("user cancelled"));
  assert.equal(cancelled.outcome(false), "aborted");
  assert.throws(() => cancelled.signal.throwIfAborted(), /user cancelled/);
} finally {
  cancelled.close();
}
let clock = 0;
const measured = guardModelRequest(undefined, 120000, () => {}, 15000, () => clock);
try {
  assert.equal(measured.snapshot().phase, "waiting");
  clock = 1000;
  measured.receivedChunk(); // metadata, not generated text
  assert.equal(measured.snapshot().firstChunkMs, 1000);
  assert.equal(measured.snapshot().firstContentMs, null);
  clock = 2500;
  measured.receivedChunk(7);
  assert.equal(measured.snapshot().firstContentMs, 2500);
  assert.equal(measured.snapshot().contentChars, 7);
  assert.equal(measured.snapshot().phase, "streaming");
  clock = 32500;
  assert.equal(measured.snapshot().phase, "idle");
  assert.equal(measured.snapshot().sinceLastChunkMs, 30000);
  clock = 33000;
  measured.receivedChunk(3);
  assert.equal(measured.snapshot().phase, "streaming");
  assert.equal(measured.snapshot().maxChunkGapMs, 30500);
  assert.equal(measured.snapshot().contentChars, 10);
  assert.equal(measured.snapshot().chunks, 3);
  assert.equal(measured.outcome(true), "completed");
  clock = 120000;
  assert.throws(() => measured.checkDeadline(), /Model response exceeded/);
  assert.equal(measured.outcome(false), "deadline");
} finally {
  measured.close();
}
console.log("model-request: ok");
