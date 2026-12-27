export type DiscoveryOptions = { decompose?: boolean; fusion?: boolean; assessment?: boolean; recovery?: boolean; expand?: boolean };

export function discoveryOptionsFromEnv(env = process.env): DiscoveryOptions | undefined {
  const decompose = env.FORGE_QUERY_DECOMPOSITION === "1";
  const fusion = env.FORGE_RETRIEVAL_FUSION === "1";
  const assessment = env.FORGE_EVIDENCE_ASSESSMENT === "1";
  const recovery = env.FORGE_EVIDENCE_RECOVERY === "1";
  const expand = env.FORGE_DISCOVERY_EXPAND === "1";
  return decompose || fusion || assessment || recovery || expand ? {...(decompose?{decompose:true}:{}), ...(fusion?{fusion:true}:{}), ...(assessment?{assessment:true}:{}), ...(recovery?{recovery:true}:{}), ...(expand?{expand:true}:{})} : undefined;
}

/** Deliberately narrow, model-free parser for explicitly coordinated questions.
 * Do not split alternative, comparison, code, or single-phrase constructions.
 * This is a retrieval plan heuristic, not a general language parser. */
export function decomposeQuery(query: string, sharedPrefix = false): [string,string] | undefined {
  const text = query.trim().replace(/\?$/, "").trim();
  if (text.length > 240 || /[^a-z\d\s-]/i.test(text) ||
      /\b(?:or|versus|vs|between|difference|compare|then|also|either|neither)\b/i.test(text)) return undefined;
  // Split only explicit shared requirements, keeping the subject in both facets.
  // E.g. "what documentation is required for X and Y".
  const shared = sharedPrefix ? /^what ([a-z][a-z -]{1,50}) (?:is|are) (?:needed|required) for (.+)$/i.exec(text) : null;
  if (shared) {
    const parts = shared[2].split(/\s+and\s+/i);
    if (!/\band\b/i.test(shared[1]) && parts.length === 2 && parts.every(part => part.trim().split(/\s+/).length >= 2)) {
      const facets = parts.map(part => shared[1].trim() + " " + part.trim());
      if (facets.every(facet=>facet.length<=120) && facets[0].toLowerCase()!==facets[1].toLowerCase()) return [facets[0],facets[1]];
    }
    return undefined;
  }
  const match = /^(what (?:are|is)|where (?:are|is)|how long (?:do|does))\s+(.+)$/i.exec(text);
  if (!match) return undefined;
  const parts = match[2].split(/\s+and\s+/i);
  if (parts.length !== 2) return undefined;
  // In coordinated duration questions, strip only a known shared predicate.
  if (/^how long/i.test(match[1])) {
    const duration = /\s+(?:last|expire|stay valid)$/i;
    if (!duration.test(parts[1])) return undefined;
    parts[1] = parts[1].replace(duration,"");
  }
  const normalize = (value: string) => value.trim().replace(/^(?:the|a|an)\s+/i,"").replace(/\s+/g," ");
  const first = normalize(parts[0]), second = normalize(parts[1]);
  const meaningful = (value: string) => value.toLowerCase().match(/[a-z0-9]+/g)?.filter(word=>word.length>1 && !/^(?:the|and|are|is|of|to|in|for|on|a|an)$/.test(word)).length ?? 0;
  if (first.length > 120 || second.length > 120 || meaningful(first) < 2 || meaningful(second) < 2 ||
      first.toLowerCase() === second.toLowerCase()) return undefined;
  return [first,second];
}

