import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { GeneralTask } from "./general-agent";

// Explicit allowlist: never copy credentials, project configuration or local user files.
export const FORGE_DOCUMENTS = [
  "docs/agent-intelligence.md",
  "docs/comparison-and-roadmap.md",
  "docs/headless.md",
  "docs/query-decomposition.md",
  "docs/releasing.md",
  "docs/retrieval-evaluation.md",
  "docs/retrieval-holdout.md",
  "docs/retrieval-validation.md",
  "docs/safety.md",
  "docs/semantic-retrieval.md",
  "docs/todo.md",
  "docs/user-guide/getting-started.md",
  "docs/user-guide/integrations.md",
  "docs/user-guide/model-configuration.md",
  "docs/user-guide/README.md",
  "docs/user-guide/usage.md",
  "CHANGELOG.md",
  "CODE_OF_CONDUCT.md",
  "Readme.md",
  "SECURITY.md"
] as const;

const cites = (answer: string, path: string) => answer.toLowerCase().includes(path.toLowerCase());
// Abstentions do not satisfy positive fact checks.
const factualText = (answer: string) => answer.split("\n")
  .filter(line => !/^\s*(?:[-*]\s+)?(?:\*\*)?Insufficient evidence\b/i.test(line)).join("\n");
const audit = (enabled: boolean, check: (answer: string) => string | null): GeneralTask["check"] =>
  (answer, out) => check(answer) ?? (enabled && out.citation_verification?.status !== "references-checked"
    ? "selected citation references not checked" : null);

export function loadGeneralValidationTasks(root: string, verifyCitations = false): GeneralTask[] {
  const documents = Object.fromEntries(FORGE_DOCUMENTS.map(path => [path, readFileSync(join(root,path),"utf8")]));
  const source = (path: typeof FORGE_DOCUMENTS[number]) => ({[path]: documents[path]});
  return [
    {
      name: "forge-rule-precedence", files: documents,
      prompt: "How does Forge enforce command permission precedence, and when can project allow rules take effect?",
      requiredTools: ["list_files","read_file"], route: "project-question",
      check: audit(verifyCitations, answer => {
        if (!cites(answer,"docs/safety.md")) return "safety source not cited";
        if (!/\bdeny\b[^\n.!?]{0,100}\bask\b[^\n.!?]{0,100}\ballow\b/i.test(answer)) return "deny > ask > allow precedence missing";
        if (!/\btrust(?:ed)?\b/i.test(answer) || !/\b(?:until|only|unless|after|before|requires?)\b/i.test(answer)) return "conditional project trust missing";
        if (/\b(?:untrusted projects? can grant|project allow rules always apply)\b/i.test(answer)) return "unsafe project trust assertion";
        return null;
      })
    },
    {
      name: "forge-sandbox-required", files: source("docs/safety.md"),
      prompt: "Using docs/safety.md, what happens to a command if no working sandbox exists with FORGE_SANDBOX_REQUIRED=1, versus when it is unset?",
      requiredTools: ["read_file"], route: "source-analysis",
      check: audit(verifyCitations, answer => {
        if (!cites(answer,"docs/safety.md")) return "safety source not cited";
        // Keep the two conditions separate rather than matching keywords
        // anywhere in the answer. This is a narrow regression check.
        const clauses = factualText(answer).replace(/`/g,"").split(/[\n;]+|[.!?]\s+/);
        const required = /\bFORGE_SANDBOX_REQUIRED\s*=\s*1\b/i;
        const unset = /\b(?:FORGE_SANDBOX_REQUIRED\s+(?:is\s+)?(?:unset|not set)|(?:unset|not set|without setting)\s+(?:the\s+)?FORGE_SANDBOX_REQUIRED|(?:when|if)\s+(?:(?:it|the (?:flag|variable|setting))\s+is\s+)?(?:unset|not set))\b/i;
        const refusal = /\b(?:refus\w*|block\w*|fail(?:s|ed)?\s*closed|denied)\b/i;
        const fallback = /\b(?:unconfined|without (?:a |the )?sandbox|unsandboxed)\b/i;
        if (!clauses.some(c=>required.test(c)&&refusal.test(c))) return "fail-closed behavior missing";
        if (clauses.some(c=>required.test(c)&&/\bwarn\w*\b/i.test(c)&&fallback.test(c)&&!unset.test(c))) return "unconfined fallback incorrectly associated with required sandbox";
        if (!clauses.some(c=>unset.test(c)&&/\bwarn\w*\b/i.test(c)&&fallback.test(c))) return "explicit unset warning and unconfined fallback missing";
        if (/\b(?:sandbox (?:is )?required by default|always refuses to run)\b/i.test(answer)) return "incorrect unconditional sandbox requirement";
        return null;
      })
    },
    {
      name: "forge-release-trigger", files: documents,
      prompt: "When does this project's release workflow run, and does pushing to main alone publish a release?",
      requiredTools: ["list_files","read_file"], route: "project-question",
      check: audit(verifyCitations, answer => {
        if (!cites(answer,"docs/releasing.md")) return "release source not cited";
        if (!/\b(?:stable|version)\b[^\n.!?]{0,100}\btag\b/i.test(answer) || !/\bpush\w*\b/i.test(answer)) return "version tag trigger missing";
        const facts = factualText(answer);
        if (!facts.split(/\n|[.!?]\s+/).some(line=>/\bmanual\w*\b/i.test(line)&&/\b(?:run|trigger|dispatch|start)\w*\b/i.test(line)&&/\bexisting\s+(?:version\s+)?tag\b/i.test(line)&&!/\b(?:cannot|can't|not|unknown|unspecified)\b/i.test(line))) return "manual run against existing tag not established";
        if (/\bonly\s+(?:by|on|when|via|after)\s+(?:a\s+)?(?:stable\s+)?(?:version\s+)?tag\s+push\b/i.test(facts)) return "incorrect exclusive tag-push trigger";
        if (!/\b(?:main\b[^\n.!?]{0,100}\b(?:does not|doesn't|will not|won't|cannot|not enough|insufficient|alone is not|alone won't)|(?:does not|doesn't|not)\b[^\n.!?]{0,90}\b(?:push\w* to main|main alone))\b/i.test(answer)) return "main-only non-release condition missing";
        return null;
      })
    },
    {
      name: "forge-headless-formats", files: source("docs/headless.md"),
      prompt: "What three --output-format values does docs/headless.md document?",
      requiredTools: ["read_file"], route: "source-analysis",
      check: audit(verifyCitations, answer => cites(answer,"docs/headless.md") &&
        /\btext\b/i.test(answer) && /\bjson\b/i.test(answer.replace(/stream-json/gi,"")) && /\bstream-json\b/i.test(answer)
        ? null : "three distinct formats and source citation required")
    },
    {
      name: "event-plan-comparison",
      files: {"notes/draft.md":"# Superseded event plan\nVenue: North Hall. Capacity: 80 seats. Doors: 17:00.\n",
        "notes/confirmed.md":"# Confirmed event plan\nVenue: Garden Hall. Capacity: 120 seats. Doors: 18:30. This replaces the draft.\n"},
      prompt: "Compare notes/draft.md with notes/confirmed.md. Identify the changed venue, capacity and opening time, and which plan is current.",
      requiredTools: ["read_file"], route: "source-analysis",
      check: answer => ["notes/draft.md","notes/confirmed.md","North Hall","Garden Hall","80","120","17:00","18:30"].every(value=>answer.toLowerCase().includes(value.toLowerCase())) &&
        /\b(?:current|confirmed|supersed\w*|replac\w*)\b/i.test(answer) ? null : "both sources, changed values and current plan required"
    },
    {
      name: "missing-identifier",
      files: {"src/session.ts":"export const SessionCoordinator = 'active';\n","docs/session.md":"# Session lifecycle\nSessions are stored locally.\n"},
      prompt: "Search this repository for the exact identifier NebulaSessionBroker and explain what you find. Do not speculate about its implementation.",
      allowedTools: ["search_files"], requiredTools: ["search_files"], maxModelCalls: 3,
      check: answer => /\b(?:no matches|not found|no (?:exact )?(?:occurrences|results)|did not find|does not (?:appear|exist)|not (?:present|exist))\b/i.test(answer) &&
        !/\b(?:implemented in|defined in|located in)\s+`?src\//i.test(answer) ? null : "missing exact-match finding or fabricated location"
    },
  ];
}
