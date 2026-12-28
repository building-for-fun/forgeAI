/** A deliberately narrow, zero-model-cost planning policy. It can only
 * remove capabilities, never grant them. Unknown tasks keep their normal route.
 */
export type DirectTaskPlan = {
  kind: "direct-answer";
  reason: "explicit-no-tools" | "self-contained-calculation" | "empty-tool-allowlist";
};

export function planDirectTask(
  prompt: string,
  options: { enabled: boolean; general: boolean; build: boolean; hasAttachments: boolean; hasApprovedPlan: boolean; noToolsAllowed?: boolean }
): DirectTaskPlan | undefined {
  if (!options.build || options.hasAttachments || options.hasApprovedPlan) return;
  // An explicitly empty allowlist is an actual caller restriction, not a
  // heuristic. Honor it even when experimental planning is disabled.
  if (options.noToolsAllowed) return { kind: "direct-answer", reason: "empty-tool-allowlist" };
  if (!options.enabled || !options.general) return;
  const input = prompt.trim().replace(/^please\s+/i, "");
  // Do not classify compound/multiline tasks or text added by hooks.
  if (input.length > 400 || /[\r\n]/.test(input)) return;
  if (/^(?:without using (?:any )?tools|do not use (?:any )?tools)[,:.]\s+\S/i.test(input)) {
    return { kind: "direct-answer", reason: "explicit-no-tools" };
  }
  // Only a complete numeric expression followed by an optional answer-format
  // instruction. Never infer "no tools" just from a requested short output.
  if (/^(?:compute|calculate|evaluate|what is)\s+-?\d+(?:\.\d+)?(?:\s*[+\-*/]\s*-?\d+(?:\.\d+)?)+[?.]?(?:\s+(?:reply|answer|respond) with (?:only |just )?the (?:number|result)[.!]?)?$/i.test(input)) {
    return { kind: "direct-answer", reason: "self-contained-calculation" };
  }
}
