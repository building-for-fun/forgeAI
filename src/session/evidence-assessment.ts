import { terms } from "./relevance";
import { retrievalConcepts } from "./retrieval-concepts";

type Candidate = {path:string; passages:readonly string[]};

/** Diagnostic only. A mention is not evidence of entailment or answerability.
 * Assess only selected, masked source passages, not rendering metadata. */
export function assessEvidence(query:string, lexical:readonly Candidate[], selected:readonly Candidate[]) {
  const queryTerms = [...new Set(terms(query))].slice(0,64);
  const concepts = retrievalConcepts(query);
  const coverage = (passages:readonly string[]) => {
    const present = new Set(passages.flatMap(terms));
    const presentConcepts = new Set(passages.flatMap(retrievalConcepts));
    const missing = queryTerms.filter(term=>!present.has(term));
    return {
      matchedTerms:queryTerms.length-missing.length,
      // Query-derived labels only; never emit source content.
      missingTerms:missing.slice(0,16).map(term=>term.slice(0,64)),
      omittedMissingTerms:Math.max(0,missing.length-16),
      matchedConcepts:concepts.filter(concept=>presentConcepts.has(concept)),
      missingConcepts:concepts.filter(concept=>!presentConcepts.has(concept)),
    };
  };
  const assess = (candidates:readonly Candidate[]) => {
    const bounded = candidates.slice(0,3);
    return {
      union:coverage(bounded.flatMap(candidate=>candidate.passages.slice(0,12))),
      sources:bounded.map(candidate=>{
        const passages=candidate.passages.slice(0,12);
        const best=passages.map(passage=>coverage([passage])).sort((a,b)=>
          b.matchedTerms-a.matchedTerms || b.matchedConcepts.length-a.matchedConcepts.length)[0];
        return {path:candidate.path,passages:passages.length,union:coverage(passages),bestPassage:best??null};
      }),
    };
  };
  return {method:"evidence-coverage-v1" as const,queryTermCount:queryTerms.length,queryConcepts:concepts,
    semanticValidation:false as const,lexical:assess(lexical),selected:assess(selected)};
}
export type EvidenceAssessment = ReturnType<typeof assessEvidence>;
