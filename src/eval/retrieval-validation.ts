import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { evaluateSuite } from "./retrieval-holdout";
import { validationCases, validationDocuments } from "./retrieval-validation-fixtures";
import { semanticFromEnv, type SemanticOptions } from "../session/semantic";

export async function evaluateValidation(semantic?: SemanticOptions) {
  const lexical = await evaluateSuite(validationCases,validationDocuments);
  if (!semantic) return {lexical};
  if (!semantic.grounding) throw Error("Validation comparison requires grounded semantic retrieval.");
  const adaptive = await evaluateSuite(validationCases,validationDocuments,semantic,{decompose:true,assessment:true});
  const fusion = await evaluateSuite(validationCases,validationDocuments,semantic,{decompose:true,fusion:true,assessment:true});
  const recovery = await evaluateSuite(validationCases,validationDocuments,semantic,{decompose:true,fusion:true,recovery:true,assessment:true});
  return {lexical,adaptive,fusion,recovery};
}

if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const semantic=semanticFromEnv();
  if(!semantic?.grounding && process.env.FORGE_SEMANTIC==="1") {
    console.error("Enable FORGE_SEMANTIC_GROUNDING=1 for the comparison.");
    process.exitCode=1;
  } else {
    const report=await evaluateValidation(semantic);
    if(process.argv.includes("--json")) console.log(JSON.stringify({corpus:"gallery-validation-v1",model:semantic?.model??null,cutoff:semantic?.minScore??null,...report},null,2));
    else {
      const reports = [{mode:"lexical",r:report.lexical},
        ...(report.adaptive?[{mode:"adaptive",r:report.adaptive}]:[]),
        ...(report.fusion?[{mode:"fusion",r:report.fusion}]:[]),
        ...(report.recovery?[{mode:"recovery",r:report.recovery}]:[])];
      console.table(reports.map(({mode,r})=>({
        mode,strictPassed:r.metrics.strictPassed,cases:r.metrics.cases,passageRecall:r.metrics.passageRecall,
        falsePositives:r.metrics.falsePositiveQueries,negativeAbstention:r.metrics.negativeAbstention,
        deniedCorrect:r.metrics.deniedCorrect,failed:r.metrics.embeddingFailures,embeddedChunks:r.metrics.embeddedDocumentChunks,
      })));
      console.table(report.lexical.results.map((r,i)=>({case:r.id,category:r.category,
        lexical:r.strictPassed,adaptive:report.adaptive?.results[i].strictPassed??"-",
        fusion:report.fusion?.results[i].strictPassed??"-",recovery:report.recovery?.results[i].strictPassed??"-",
        selected:(report.recovery?.results[i]??r).selected.join(", ")||"-",
      })));
      if(report.recovery) {
        console.table(report.recovery.categories);
        console.table(report.recovery.results.filter(r=>!r.strictPassed).map(r=>({
          case:r.id,expected:r.expectedPaths.join(", ")||"-",selected:r.selected.join(", ")||"-",
          missingPassages:r.missingPassages.length,extraSources:r.extraSources.length,
          semantic:r.semantic?.status??r.decomposition?.facets.map(f=>f.semantic?.status??f.status).join(",")??"-",
        })));
      }
      console.log("gallery-validation-v1 | cutoff:",semantic?.minScore??"offline","| fresh synthetic corpus; no chat calls or persistent cache.");
    }
  }
}
