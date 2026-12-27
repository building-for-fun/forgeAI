import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { calibrateRetrieval } from "./retrieval-calibration";
import { adaptiveCases, adaptiveDocuments } from "./retrieval-adaptive";
import { holdoutCases, holdoutDocuments } from "./retrieval-holdout-fixtures";
import { semanticFromEnv, type SemanticOptions } from "../session/semantic";

// Fixed grid; do not select or persist a product threshold from these fixtures.
export const ADAPTIVE_CUTOFFS = [0.25,0.30,0.35,0.40,0.45,0.50] as const;
export async function calibrateAdaptive(semantic: SemanticOptions, cutoffs:readonly number[]=[...ADAPTIVE_CUTOFFS,semantic.minScore]) {
  const focused = await calibrateRetrieval(semantic,cutoffs,adaptiveCases,adaptiveDocuments,{decompose:true});
  const holdout = await calibrateRetrieval(semantic,cutoffs,holdoutCases,holdoutDocuments,{decompose:true});
  return {focused,holdout};
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const semantic=semanticFromEnv();
  if(!semantic || !semantic.grounding){
    console.error("Enable FORGE_SEMANTIC=1 and FORGE_SEMANTIC_GROUNDING=1 for grounded adaptive calibration.");
    process.exitCode=1;
  } else {
    const report=await calibrateAdaptive(semantic);
    if(process.argv.includes("--json")) console.log(JSON.stringify(report,null,2));
    else {
      console.table(report.focused.results.map((f,i)=>{
        const h=report.holdout.results[i];
        return {cutoff:f.threshold,focused:f.strictPassed+"/4",focusedRecall:f.passageRecall,
          holdout:h.strictPassed+"/22",holdoutRecall:h.passageRecall,
          focusedFalsePositives:f.falsePositiveCases.length,holdoutFalsePositives:h.falsePositiveCases.length,
          deniedCorrect:f.deniedCorrect+h.deniedCorrect,failedCases:f.failedSemanticCases.length+h.failedSemanticCases.length};
      }));
      console.log("Model:",report.focused.model,"| grounding:",report.focused.grounding,
        "| provider requests:",report.focused.embeddingRequests+report.holdout.embeddingRequests,
        "| reused:",report.focused.reusedRequests+report.holdout.reusedRequests);
      console.log("Diagnostic sweep only; no threshold selected or persisted. Separate corpora, no chat calls or persistent cache.");
    }
  }
}
