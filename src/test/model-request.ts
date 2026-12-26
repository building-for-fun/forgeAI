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
  assert.throws(() => guard.signal.throwIfAborted(), /Model response exceeded/);
  assert.ok(progress.includes(true));
} finally {
  guard.close();
}
const parent = new AbortController();
const cancelled = guardModelRequest(parent.signal, 10000, () => {});
try {
  parent.abort(new Error("user cancelled"));
  assert.throws(() => cancelled.signal.throwIfAborted(), /user cancelled/);
} finally {
  cancelled.close();
}
console.log("model-request: ok");
