import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { evaluateRetrieval } from "./retrieval";
import { holdoutCases, holdoutDocuments, type HoldoutCase } from "./retrieval-holdout-fixtures";
import { semanticFromEnv, type SemanticOptions } from "../session/semantic";
import { discoveryOptionsFromEnv, type DiscoveryOptions } from "../session/query-decomposition";

/** The separate corpus is not used to change the ranker or its thresholds.
 * Recall alone does not penalize irrelevant selected sources. Add source
 * precision, a stricter pass criterion, and disaggregated negative outcomes. */
export async function evaluateHoldout(semantic?: SemanticOptions, options?: DiscoveryOptions) {
  return evaluateSuite(holdoutCases,holdoutDocuments,semantic,options);
}

export async function evaluateSuite(fixtures:readonly HoldoutCase[],documents:Readonly<Record<string,string>>,
  semantic?:SemanticOptions, options?:DiscoveryOptions) {
  // Independent evaluation must not read or write the persistent project cache.
  const report = await evaluateRetrieval(fixtures,documents,semantic ? {...semantic,openCache:undefined} : undefined,options);
  const cases = report.results.map((r,i) => {
    const category = fixtures[i].category;
    const extras = r.selected.filter(path => !r.expectedPaths.includes(path));
    const sourcePrecision = r.expectedPaths.length ?
      (r.selected.length ? (r.selected.length-extras.length)/r.selected.length : 0) : null;
    return {...r,category,sourcePrecision,extraSources:extras,strictPassed:r.passed && extras.length===0};
  });
  const categories = [...new Set(cases.map(r=>r.category))].map(category => {
    const subset = cases.filter(r=>r.category===category);
    return {category,cases:subset.length,passed:subset.filter(r=>r.passed).length,strictPassed:subset.filter(r=>r.strictPassed).length};
  });
  const answerable = cases.filter(r=>r.expectedPaths.length);
  const negatives = cases.filter(r=>r.category==="hard-negative" || r.category==="out-of-domain");
  const denied = cases.filter(r=>r.category==="denied");
  return {
    ...report, model:semantic?.model ?? null, metrics:{
      ...report.metrics,
      strictPassed:cases.filter(r=>r.strictPassed).length,
      macroSourcePrecision:answerable.reduce((sum,r)=>sum+(r.sourcePrecision??0),0)/answerable.length,
      extraSources:answerable.reduce((sum,r)=>sum+r.extraSources.length,0),
      falsePositiveQueries:negatives.filter(r=>r.selected.length>0).length,
      negativeCases:negatives.length,
      negativeAbstention:negatives.filter(r=>r.abstentionCorrect).length/negatives.length,
      deniedCorrect:denied.filter(r=>r.abstentionCorrect).length,
      deniedCases:denied.length,
      embeddingFailures:cases.filter(r=>r.semantic?.status==="failed" || r.decomposition?.facets.some(f=>f.semantic?.status==="failed")).length,
      embeddedDocumentChunks:cases.reduce((sum,r)=>sum+(r.semantic?.embeddedChunks??0)+(r.decomposition?.facets.reduce((n,f)=>n+(f.semantic?.embeddedChunks??0),0)??0),0),
    },
    categories, results:cases,
  };
}

if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const semantic = semanticFromEnv();
  const lexical = await evaluateHoldout();
  const options = discoveryOptionsFromEnv();
  const report = semantic || options ? await evaluateHoldout(semantic,options) : lexical;
  if (process.argv.includes("--json")) console.log(JSON.stringify({lexical, ...(options ? {adaptive:report} : semantic ? {semantic:report}: {})},null,2));
  else {
    console.table(report.results.map(r=>({case:r.id,category:r.category,selected:r.selected.join(", ")||"-",
      passed:r.passed,strict:r.strictPassed,semantic:r.semantic?.status??"-", ...(options?.fusion ? {fusion:r.fusion?.status??"-"} : {}), ...(options?.decompose ? {facets:r.decomposition?.facets.map(f=>f.retrieval + ":" + (f.semantic?.status ?? f.status)).join(", ")??"-"} : {})})));
    console.table(report.categories);
    console.log("Lexical metrics:",lexical.metrics);
    if (options) console.log("Adaptive metrics:",report.metrics);
    else if (semantic) console.log("Semantic metrics:",report.metrics);
    console.log("Separate synthetic corpus, no default changes or persistent cache.");
  }
}


