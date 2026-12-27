import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { evaluateHoldout } from "./retrieval-holdout";
import { semanticFromEnv, type SemanticOptions } from "../session/semantic";

export async function evaluateFusion(semantic:SemanticOptions) {
  if(!semantic.grounding) throw Error("Guarded fusion requires grounded semantic retrieval");
  const baseline=await evaluateHoldout(semantic,{decompose:true});
  const fusion=await evaluateHoldout(semantic,{decompose:true,fusion:true});
  return {baseline,fusion,changes:fusion.results.map((r,i)=>({id:r.id,
    before:baseline.results[i].selected,after:r.selected,beforePassed:baseline.results[i].strictPassed,afterPassed:r.strictPassed,
    fusion:r.fusion?.status??r.decomposition?.facets.map(f=>f.fusion?.status).filter(Boolean).join(",")??"-"}))
    .filter(r=>r.before.join("|")!==r.after.join("|") || r.beforePassed!==r.afterPassed || (r.fusion && r.fusion!=="-"))};
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const semantic=semanticFromEnv();
  if(!semantic?.grounding) {
    console.error("Enable FORGE_SEMANTIC=1 and FORGE_SEMANTIC_GROUNDING=1.");
    process.exitCode=1;
  } else {
    const report=await evaluateFusion(semantic);
    if(process.argv.includes("--json")) console.log(JSON.stringify(report,null,2));
    else {
      console.table([{mode:"adaptive",metrics:report.baseline.metrics},{mode:"guarded fusion",metrics:report.fusion.metrics}].map(({mode,metrics})=>{
        return {mode,strictPassed:metrics.strictPassed,passageRecall:metrics.passageRecall,
          falsePositives:metrics.falsePositiveQueries,negativeAbstention:metrics.negativeAbstention,
          deniedCorrect:metrics.deniedCorrect,failed:metrics.embeddingFailures,embeddedChunks:metrics.embeddedDocumentChunks};
      }));
      console.table(report.changes.map(r=>({...r,before:r.before.join(", ")||"-",after:r.after.join(", ")||"-"})));
      console.log("Same configured cutoff:",semantic.minScore,"| no chat calls or persistent cache; inspected synthetic holdout, not unseen validation.");
    }
  }
}
