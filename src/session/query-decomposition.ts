export type DiscoveryOptions = { decompose?: boolean; fusion?: boolean; assessment?: boolean };

export function discoveryOptionsFromEnv(env = process.env): DiscoveryOptions | undefined {
  const decompose = env.FORGE_QUERY_DECOMPOSITION === "1";
  const fusion = env.FORGE_RETRIEVAL_FUSION === "1";
  const assessment = env.FORGE_EVIDENCE_ASSESSMENT === "1";
  return decompose || fusion || assessment ? {...(decompose?{decompose:true}:{}), ...(fusion?{fusion:true}:{}), ...(assessment?{assessment:true}:{})} : undefined;
}

/** Deliberately narrow, model-free parser for explicitly coordinated questions.
 * Do not split alternative, comparison, code, or single-phrase constructions.
 * This is a retrieval plan heuristic, not a general language parser. */
export function decomposeQuery(query: string): [string,string] | undefined {
  const text = query.trim().replace(/\?$/, "").trim();
  if (text.length > 240 || /[^a-z\d\s-]/i.test(text) ||
      /\b(?:or|versus|vs|between|difference|compare|then|also|either|neither)\b/i.test(text)) return undefined;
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
