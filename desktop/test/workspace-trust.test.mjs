import test from "node:test";
import assert from "node:assert/strict";
import {trustOperation} from "../scripts/workspace-trust-operation.mjs";
test("trust status is read-only and trust mutation requires matching root and store",()=>{
  let trusted=false, grants=["edit_file"], mutations=0;
  const trust={root:"/repo",isTrusted:()=>trusted,trust(){trusted=true;mutations++},untrust(){trusted=false;grants=[];mutations++}};
  const store="/home/.forge/trust.json";
  assert.deepEqual(trustOperation(trust,store,["status"]),{root:"/repo",store,trusted:false});
  assert.equal(mutations,0);
  for(const args of [["trust"],["trust","/other",store],["trust","/repo","/other.json"],["status","/repo"],["trust","/repo",store,"extra"],["something"]])assert.throws(()=>trustOperation(trust,store,args));
  assert.equal(mutations,0);
  assert.equal(trustOperation(trust,store,["trust","/repo",store]).trusted,true);
  assert.deepEqual(grants,["edit_file"]);
  assert.equal(trustOperation(trust,store,["untrust","/repo",store]).trusted,false);
  assert.deepEqual(grants,[]);
});
