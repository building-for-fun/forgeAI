import type { Message } from "./context";
import type { ToolEvidence } from "./evidence";

export type ChecklistExpectation = {
  toolCallId: string;
  sourcePath: string;
  /** Exact redacted index lines extracted before context selection. */
  items: readonly string[];
};

export type ChecklistVerification = {
  method: "checklist-line-reference-v1";
  status: "passed" | "incomplete";
  sourcePath: string;
  expectedItems: number;
  selectedItems: number;
  coveredItems: number;
  missingRefs: string[];
  omittedSourceRefs: string[];
  unknownRefs: string[];
  unselectedRefs: string[];
  noLexicalOverlapRefs: string[];
  duplicateRefs: string[];
  unreferencedActions: number;
  malformedActions: number;
  outOfOrder: boolean;
  coverageScore: number;
  providerStopped: boolean;
  /** Line references verify structural coverage, NOT factual/semantic accuracy. */
  semanticValidation: false;
};

const refOf = (line: string): string => /^(L\d+)(?:\s|:)/.exec(line)?.[1] ?? "";

// A lightweight warning signal, not an entailment test. Strip the heading
// from the source so merely copying a priority label cannot count as support.
const common = new Set("a an the to of in on for by with and or is are be as at from that this it its".split(" "));
function words(value: string): Set<string> {
  return new Set((value.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
    .filter(word => !common.has(word) && word.length > 1));
}
function itemText(line: string): string {
  const headingEnd = line.indexOf("]: ");
  if (/^L\d+ \[/.test(line) && headingEnd >= 0) return line.slice(headingEnd + 3);
  return line.replace(/^L\d+:\s*/, "");
}

/** Verify numbered actions against precisely the evidence sent to the model.
 * Scope: a single explicit checklist source. No LLM call, embeddings, or file reads.
 * A citation alone is not proof that its action faithfully represents the source.
 */
export function verifyChecklistResponse(
  expectation: ChecklistExpectation,
  activeMessages: readonly Message[],
  answer: string,
  finishReason: string | null,
): ChecklistVerification {
  const expected = new Map(expectation.items.map(line => [refOf(line), line]));
  const selected = new Set<string>();
  let sourceSelected = false;
  const evidenceMessage = activeMessages.find(m =>
    m.role === "tool" && m.tool_call_id === expectation.toolCallId);
  if (evidenceMessage?.role === "tool") {
    try {
      const parsed = JSON.parse(String(evidenceMessage.content)) as Partial<ToolEvidence>;
      if (parsed.status === "success" && parsed.evidence?.representation === "checklist-index" &&
          typeof parsed.message === "string") {
        sourceSelected = true;
        for (const line of parsed.message.split("\n")) {
          const ref = refOf(line);
          if (expected.get(ref) === line) selected.add(ref);
        }
      }
    } catch { /* A missing or malformed index cannot establish coverage. */ }
  }

  const counts = new Map<string, number>();
  const invalid = new Set<string>();
  const covered = new Set<string>();
  const order: string[] = [];
  const noOverlap = new Set<string>();
  let unreferencedActions = 0;
  let malformedActions = 0;
  for (const line of answer.split("\n")) {
    const numbered = /^\s*\d+[.)]\s+(.+)$/.exec(line);
    if (!numbered) continue;
    const refs = [...numbered[1].matchAll(/\[(L\d+)\]/g)].map(match => match[1]);
    if (!refs.length) {
      unreferencedActions++;
      continue;
    }
    for (const ref of refs) {
      counts.set(ref, (counts.get(ref) ?? 0) + 1);
      if (!selected.has(ref)) invalid.add(ref);
    }
    const action = numbered[1].replace(/\[L\d+\]/g, "");
    if (refs.length !== 1 || !/[\p{L}\p{N}]/u.test(action)) {
      malformedActions++;
      continue;
    }
    if (selected.has(refs[0])) {
      if (!covered.has(refs[0])) order.push(refs[0]);
      covered.add(refs[0]);
      const sourceWords = words(itemText(expected.get(refs[0]) ?? ""));
      const actionWords = words(action);
      if (sourceWords.size && ![...sourceWords].some(word => actionWords.has(word))) noOverlap.add(refs[0]);
    }
  }

  const expectedRefs = [...expected.keys()];
  const missingRefs = expectedRefs.filter(ref => !covered.has(ref));
  const omittedSourceRefs = expectedRefs.filter(ref => !selected.has(ref));
  const unknownRefs = [...invalid].filter(ref => !expected.has(ref));
  const unselectedRefs = [...invalid].filter(ref => expected.has(ref));
  const noLexicalOverlapRefs = [...noOverlap];
  const duplicateRefs = [...counts].filter(([, count]) => count > 1).map(([ref]) => ref);
  const outOfOrder = order.some((ref, i) => i > 0 &&
    expectedRefs.indexOf(ref) < expectedRefs.indexOf(order[i - 1]));
  const providerStopped = finishReason === "stop";
  const passed = sourceSelected && providerStopped && !missingRefs.length && !unknownRefs.length &&
    !unselectedRefs.length && !noLexicalOverlapRefs.length && !duplicateRefs.length && !unreferencedActions && !malformedActions && !outOfOrder;
  return {
    method: "checklist-line-reference-v1",
    status: passed ? "passed" : "incomplete",
    sourcePath: expectation.sourcePath,
    expectedItems: expected.size, selectedItems: selected.size, coveredItems: covered.size,
    missingRefs, omittedSourceRefs, unknownRefs, unselectedRefs, noLexicalOverlapRefs, duplicateRefs, unreferencedActions, malformedActions, outOfOrder,
    coverageScore: expected.size ? covered.size / expected.size : sourceSelected ? 1 : 0,
    providerStopped,
    semanticValidation: false,
  };
}
