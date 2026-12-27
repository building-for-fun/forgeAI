/** Small, explicit English software vocabulary for experimental grounding.
 * Terms belong to one concept only; multiple aliases do not count as
 * independent evidence. This is a heuristic, not semantic entailment. */
const VOCABULARY: Readonly<Record<string, string>> = {
  "audit-record": "audit log logs logging record records recorded recording history journal trail",
  "mutation": "mutation mutations mutate mutated mutating write writes writing written edit edits edited editing change changes changed changing modify modifies modified modification modifications update updates updated updating",
  "permission": "permission permissions authorization authorize authorized access privileges privilege entitlement entitlements",
  "approval": "approve approved approval approvals consent confirm confirmation prompt prompts",
  "isolation": "sandbox sandboxes sandboxed isolation isolate isolated confinement confine confined",
  "network": "network networks connection connections connectivity remote internet outbound inbound",
  "publication": "publish publishes published publishing publication distribution distribute distributed release releases released releasing rollout artifacts artifact",
  "version": "version versions versioned revision revisions edition editions tag tags",
  "storage": "storage store stores stored persistence persistent persist durable database databases",
  "cache": "cache caches cached caching reuse reused memoization",
  "latency": "latency duration delay elapsed timeout timeouts deadline deadlines",
  "failure": "failure failures fail failed error errors exception exceptions fault faults",
  "configuration": "configuration configure configured setting settings preference preferences parameters options",
  "identity": "identity identities authentication authenticate authenticated credential credentials",
  "extension": "extension extensions plugin plugins addon addons integration integrations",
  "retrieval": "retrieval retrieve retrieves retrieved search searching lookup discovery find",
};

const termConcept = new Map<string, string>();
for (const [concept, aliases] of Object.entries(VOCABULARY)) {
  for (const term of aliases.split(" ")) {
    if (termConcept.has(term)) throw new Error("Duplicate retrieval concept alias");
    termConcept.set(term, concept);
  }
}

export const MIN_QUERY_CONCEPTS = 2;
export function retrievalConcepts(text: string): string[] {
  const tokens = text.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().match(/[a-z0-9]+/g) ?? [];
  const concepts = new Set<string>();
  for (const token of tokens) {
    const concept = termConcept.get(token);
    if (concept) concepts.add(concept);
  }
  return [...concepts].sort();
}

export function hasConceptSupport(required: readonly string[], text: string): boolean {
  if (required.length < MIN_QUERY_CONCEPTS) return false;
  const present = new Set(retrievalConcepts(text));
  return required.every(concept => present.has(concept));
}


/** Additional temporal vocabulary only for experimental weak-hit recovery.
 * Keep the original grounding vocabulary and its existing behavior frozen. */
const LIFETIME = /\b(?:expire|expires|expired|expiring|expiry|expiration|expirations|lifetime|lifetimes|validity|ttl)\b/i;
export function recoveryConcepts(text: string): string[] {
  const concepts = retrievalConcepts(text);
  return LIFETIME.test(text) ? [...concepts,"lifetime"].sort() : concepts;
}
