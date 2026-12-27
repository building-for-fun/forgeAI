import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { evaluateHoldout } from "./retrieval-holdout";
import { semanticFromEnv, type SemanticOptions } from "../session/semantic";

export async function evaluateFusion(semantic:SemanticOptions,assessment=false,recovery=false) {
  if(!semantic.grounding) throw Error("Guarded fusion requires grounded semantic retrieval");
  const baseline=await evaluateHoldout(semantic,{decompose:true,assessment});
  const fusion=await evaluateHoldout(semantic,{decompose:true,fusion:true,assessment});
  const recovered=recovery?await evaluateHoldout(semantic,{decompose:true,fusion:true,assessment,recovery:true}):undefined;
  const changesBetween = (before:typeof baseline,after:typeof fusion)=>after.results.map((r,i)=>({id:r.id,
    before:before.results[i].selected,after:r.selected,beforePassed:before.results[i].strictPassed,afterPassed:r.strictPassed,
    fusion:r.fusion?.status??r.decomposition?.facets.map(f=>f.fusion?.status).filter(Boolean).join(",")??"-"}))
    .filter(r=>r.before.join("|")!==r.after.join("|") || r.beforePassed!==r.afterPassed || (r.fusion && r.fusion!=="-"));
  return {baseline,fusion,changes:changesBetween(baseline,fusion),...(recovered?{recovered,recoveryChanges:changesBetween(fusion,recovered)}:{})};
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const semantic=semanticFromEnv();
  if(!semantic?.grounding) {
    console.error("Enable FORGE_SEMANTIC=1 and FORGE_SEMANTIC_GROUNDING=1.");
    process.exitCode=1;
  } else {
    const report=await evaluateFusion(semantic,process.env.FORGE_EVIDENCE_ASSESSMENT==="1",process.env.FORGE_EVIDENCE_RECOVERY==="1");
    if(process.argv.includes("--json")) console.log(JSON.stringify(report,null,2));
    else {
      console.table([{mode:"adaptive",metrics:report.baseline.metrics},{mode:"guarded fusion",metrics:report.fusion.metrics},...(report.recovered?[{mode:"guarded recovery",metrics:report.recovered.metrics}]:[])].map(({mode,metrics})=>{
        return {mode,strictPassed:metrics.strictPassed,passageRecall:metrics.passageRecall,
          falsePositives:metrics.falsePositiveQueries,negativeAbstention:metrics.negativeAbstention,
          deniedCorrect:metrics.deniedCorrect,failed:metrics.embeddingFailures,embeddedChunks:metrics.embeddedDocumentChunks};
      }));
      console.table(report.changes.map(r=>({...r,before:r.before.join(", ")||"-",after:r.after.join(", ")||"-"})));
      if(report.recoveryChanges) {
        console.log("Recovery vs guarded fusion:");
        console.table(report.recoveryChanges.map(r=>({...r,before:r.before.join(", ")||"-",after:r.after.join(", ")||"-"})));
        const changed = new Set(report.changes.map(r=>r.id));
        console.table(report.recovered!.results.filter(r=>changed.has(r.id)).flatMap(r=>{
          const traces = r.decomposition ? r.decomposition.facets.map(f=>({facet:f.query,semantic:f.semantic})) : [{facet:"whole query",semantic:r.semantic}];
          return traces.map(({facet,semantic:s})=>({case:r.id,facet,status:s?.status??"-",bestScore:s?.bestScore??null,anchorCandidates:s?.grounding?.recovery?.eligibleChunks??0}));
        }));
      }
      if(process.env.FORGE_EVIDENCE_ASSESSMENT==="1") {
        const changed = new Set(report.changes.map(r=>r.id));
        console.table(report.fusion.results.filter(r=>changed.has(r.id)).flatMap(r=>{
          const assessments = r.decomposition ? r.decomposition.facets.map(f=>({facet:f.query,assessment:f.assessment})) : [{facet:"whole query",assessment:r.assessment}];
          return assessments.flatMap(({facet,assessment:a})=>a?[{
            case:r.id,facet,terms:a.queryTermCount,
            lexical:a.lexical.sources.map(s=>s.path).join(", ")||"-",
            lexicalMissing:a.lexical.union.missingTerms.join(", ")||"-",
            selected:a.selected.sources.map(s=>s.path).join(", ")||"-",
            selectedMissing:a.selected.union.missingTerms.join(", ")||"-",
            lexicalMissingConcepts:a.lexical.union.missingConcepts.join(", ")||"-",
          }]:[]);
        }));
      }
      console.log("Same configured cutoff:",semantic.minScore,"| no chat calls or persistent cache; inspected synthetic holdout, not unseen validation.");
    }
  }
}

