import test from "node:test";
import assert from "node:assert/strict";
import { checkPrerequisites } from "../scripts/preflight.mjs";

const ready = {nodeVersion:"22.0.0",exists:()=>true,command:()=>true};
for (const platform of ["darwin","win32","linux"]) {
  test(platform + " ready development environment",()=>{
    assert.deepEqual(checkPrerequisites({...ready,platform}),[]);
  });
}
test("missing Cargo on macOS produces actionable instructions",()=>{
  const issues=checkPrerequisites({...ready,platform:"darwin",command:name=>name!=="cargo"});
  assert.equal(issues.length,1);
  assert.match(issues[0],/rustup\.rs/);
  assert.match(issues[0],/PATH/);
});
test("Windows missing Rust recommends MSVC",()=>{
  assert.match(checkPrerequisites({...ready,platform:"win32",command:()=>false})[0],/MSVC/);
});
test("missing node dependencies and Xcode are reported together",()=>{
  const issues=checkPrerequisites({...ready,platform:"darwin",nodeVersion:"20.1.0",exists:()=>false,command:name=>name!=="xcode-select"});
  assert.equal(issues.length,4);
  assert.match(issues.join(" "),/npm ci.*npm install.*xcode-select/);
});
