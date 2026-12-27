import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { evaluateRetrieval } from "./retrieval";
import { semanticFromEnv } from "../session/semantic";
import type { RetrievalCase } from "./retrieval-fixtures";

/** Focused synthetic cases for mixed-facet fallback; not the frozen holdout.
 * Expected passages are specified independently of the retrieval scores. */
export const adaptiveDocuments = {
  "docs/runner.md":"# Job timeout\nJob timeout is 5 minutes.",
  "docs/ledger.md":"# Audit\nWrites are recorded in audit logs.",
  "docs/releases.md":"# Release\nRelease versions are tagged.",
};
export const adaptiveCases: RetrievalCase[] = [
  {id:"mixed-facets",query:"What are job timeout and mutation journal?",expected:[
    {path:"docs/runner.md",text:"Job timeout is 5 minutes."},
    {path:"docs/ledger.md",text:"Writes are recorded in audit logs."}]},
  {id:"two-paraphrases",query:"What are publication revisions and mutation journal?",expected:[
    {path:"docs/releases.md",text:"Release versions are tagged."},
    {path:"docs/ledger.md",text:"Writes are recorded in audit logs."}]},
  {id:"unanswerable",query:"What are lunar eclipses and aquatic species?",expected:[],expectedAbstention:"no-match"},
  {id:"denied",query:"What are job timeout and mutation journal?",expected:[],expectedAbstention:"rejected",rejectedPath:"docs/ledger.md"},
];

if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const semantic=semanticFromEnv();
  const lexical=await evaluateRetrieval(adaptiveCases,adaptiveDocuments,undefined,{decompose:true});
  const adaptive=semantic?await evaluateRetrieval(adaptiveCases,adaptiveDocuments,{...semantic,openCache:undefined},{decompose:true}):lexical;
  if(process.argv.includes("--json")) console.log(JSON.stringify({lexical,adaptive},null,2));
  else {
    console.table(adaptive.results.map(r=>({case:r.id,selected:r.selected.join(", ")||"-",passed:r.passed,
      facets:r.decomposition?.facets.map(f=>f.retrieval+":"+ (f.semantic?.status??f.status)).join(", ")??"-"})));
    if (semantic) {
      console.table(adaptive.results.flatMap(r=>r.decomposition?.facets.map(f=>({
        case:r.id,facet:f.query,status:f.semantic?.status??f.status,
        bestScore:f.semantic?.bestScore??null,cutoff:f.semantic?.minScore??null,
        eligible:f.semantic?.grounding?.eligibleChunks??null,
        embedded:f.semantic?.embeddedChunks??0,
        topSource:f.semantic?.topCandidates?.[0]?.sourcePath??"-",
        selected:f.path??"-",
      }))??[]));
    }
    console.log("Decomposition only:",lexical.metrics);
    if(semantic) console.log("Decomposition + semantic fallback:",adaptive.metrics);
    console.log("Focused synthetic cases; no chat calls or persistent cache. Not the holdout benchmark.");
  }
}
