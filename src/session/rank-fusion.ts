/** Source-level rank fusion over grounded semantic candidates only.
 * A weak lexical hit alone is ineligible. Scores from different rankers are
 * never compared directly. Keep the actual selected semantic excerpts. */
export const RRF_K = 60;
export type FusionTrace = {
  method:"guarded-rrf-v1";
  status:"matched"|"no-match"|"failed";
  lexicalCoverage:number;
  queryTerms:number;
  candidates:{path:string;lexicalRank:number|null;semanticRank:number;rrfScore:number}[];
};

export function guardedRrf<T extends {path:string}>(lexical:readonly T[],semantic:readonly T[]) {
  return semantic.map((source,i)=>{
    const rank=lexical.findIndex(x=>x.path===source.path)+1;
    const rrfScore=1/(RRF_K+i+1)+(rank?1/(RRF_K+rank):0);
    return {source,lexicalRank:rank||null,semanticRank:i+1,rrfScore};
  }).sort((a,b)=>b.rrfScore-a.rrfScore || a.semanticRank-b.semanticRank || a.source.path.localeCompare(b.source.path));
}

/** Deliberately conservative, opt-in routing heuristic. Single-term queries
 * are not weak simply because they have one term. No semantics are inferred
 * from the coverage ratio. */
export function weakLexicalCoverage(matchedTerms:number,queryTerms:number):boolean {
  return queryTerms>1 && (matchedTerms<2 || matchedTerms/queryTerms<0.6);
}
