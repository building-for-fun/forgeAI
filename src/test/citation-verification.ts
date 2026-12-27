import assert from "node:assert/strict";
import { verifyCitations } from "../session/citation-verification";
import type { Message } from "../session/context";

const path = "docs/ops.md";
const messages = (evidence: object, status="success", name="read_file"): Message[] => [
  {role:"assistant",content:"",tool_calls:[{type:"function",id:"current",function:{name,arguments:JSON.stringify({path})}}]},
  {role:"tool",tool_call_id:"current",content:JSON.stringify({status,message:"Header\nData\n[Lines 900-999]",evidence:{sourcePath:path,...evidence}})},
];
const raw=messages({representation:"raw",truncated:false});
const ranked=messages({representation:"ranked-excerpts",truncated:true,relevance:{selected:[{startLine:10,endLine:12},{startLine:20,endLine:25}]}});
const verify=(answer:string, active=raw, reason:string|null="stop")=>verifyCitations(active,answer,reason);
assert.equal(verify("- A claim [docs/ops.md:L2]").status,"references-checked");
assert.equal(verify("- A claim [docs/ops.md:L1-L3]").validCitations,1);
assert.equal(verify("- A claim [docs/ops.md:L12]",ranked).status,"references-checked");
assert.equal(verify("- A claim [docs/ops.md:2]").status,"references-checked");
assert.equal(verify("- A claim [docs/ops.md:10-12]",ranked).validCitations,1);
assert.equal(verify("- A claim [docs/ops.md:L10-12]",ranked).validCitations,1);
assert.equal(verify("- A claim [docs/ops.md:11-20]",ranked).invalidCitations,1);
assert.equal(verify("- A claim [docs/ops.md:999]",ranked).invalidCitations,1);
assert.equal(verify("- A claim [docs/other.md:10-12]",ranked).invalidCitations,1);
assert.equal(verify("- A claim [docs/ops.md]").uncitedLines,1);
assert.equal(verify("- A claim [docs/ops.md:0]").invalidCitations,1);
for (const citation of ["[docs/ops.md:L0]","[docs/ops.md:L4]","[docs/ops.md:L3-L1]","[docs/other.md:L1]"]) {
  assert.equal(verify("- Claim "+citation).invalidCitations,1,citation);
}
assert.equal(verify("- Claim [docs/ops.md:L11-L20]",ranked).invalidCitations,1);
assert.equal(verify("- Claim [docs/ops.md:L900]",raw).invalidCitations,1);
assert.equal(verify("- Claim [docs/ops.md:L2]",messages({representation:"raw",truncated:false,contextTrimmed:true})).invalidCitations,1);
assert.equal(verify("- Claim [docs/ops.md:L2]",messages({representation:"excerpt",truncated:true})).invalidCitations,1);
assert.equal(verify("- Claim [docs/ops.md:L2]",messages({representation:"raw",truncated:false},"rejected")).invalidCitations,1);
assert.equal(verify("- Claim [docs/ops.md:L2]",messages({representation:"raw",truncated:false},"success","list_files")).invalidCitations,1);
assert.equal(verify("- Claim [docs/ops.md:L2]",raw.slice(1)).invalidCitations,1);
assert.equal(verify("- Claim [docs/ops.md:L2]",[]).status,"incomplete");
assert.equal(verify("- Claim without a citation").uncitedLines,1);
assert.equal(verify("Heading\n- Claim [docs/ops.md:L2]").malformedLines,1);
assert.equal(verify("- Insufficient evidence: unknown").status,"abstention-only");
assert.equal(verify("- Claim [docs/ops.md:L2]\n- Insufficient evidence: unknown").status,"references-checked");
assert.equal(verify("- Claim [docs/ops.md:L2]",raw,"length").status,"incomplete");
assert.equal(verify("").status,"incomplete");
assert.equal(verify("- [docs/ops.md:L2]").status,"incomplete");
assert.equal(verify("- Invented claim [docs/ops.md:L2]").semanticValidation,false);
console.log("citation-verification: ok");
