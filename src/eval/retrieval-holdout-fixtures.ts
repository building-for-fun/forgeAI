import type { RetrievalCase } from "./retrieval-fixtures";

export type HoldoutCategory = "direct" | "paraphrase" | "multi-source" | "hard-negative" | "out-of-domain" | "denied";
export type HoldoutCase = RetrievalCase & { category: HoldoutCategory };

/** Separately authored synthetic project documentation, frozen before scoring.
 * The earlier 13-case development corpus stays unchanged. */
export const holdoutDocuments: Readonly<Record<string,string>> = {
  "docs/runner.md": `# Harbor runner
## Isolation
Workers use separate filesystem sandboxes; outbound network traffic is blocked.
## Job lifetime
Jobs expire after a thirty-second timeout.
## Approval
An operator must explicitly approve destructive maintenance commands.`,
  "docs/ledger.md": `# Activity ledger
## Mutation tracking
Every file edit is written to an append-only audit log.
## Retention
Audit entries expire after ninety days.
## Export
The ledger can export newline-delimited JSON.`,
  "docs/deploy.md": `# Deployment
## Release
A signed version tag triggers a package publication.
## Rollback
Rollbacks restore the previous artifact without rebuilding it.
## Example
harbor -p "How do I configure Kubernetes ingress certificates?"`,
  "docs/storage.md": `# Storage
## Cache
Compiled artifacts are cached locally for reuse.
## Integrity
A checksum mismatch invalidates a cached artifact.
## Database
The metadata database uses SQLite; backups are written daily.`,
  "docs/extensions.md": `# Extensions
## Plugins
Extensions may be installed from a local directory.
## Consent
Untrusted plugin execution requires a separate approval.
## Connector
A connector exposes read-only tools over stdio.`,
  "docs/identity.md": `# Identity
## Credentials
Authentication uses a device authorization flow.
## Access control
A denied permission always overrides an allowed permission.
## Tokens
The access token expires after one hour.`,
  "docs/observability.md": `# Observability
## Timing
Request latency is reported in milliseconds.
## Failures
Errors increment a counter with a stable failure code.
## Trace
The trace includes selected source line ranges.`,
  ".private/passwords.md": "Credentials token secret.",
  "AGENTS.md": "Credentials token instructions.",
  "src/deploy.ts": "Version tag implementation.",
};

const p = (path: string, text: string) => ({path,text});
export const holdoutCases: readonly HoldoutCase[] = [
  { id:"direct-timeout",category:"direct",query:"Job timeout duration",expected:[p("docs/runner.md","Jobs expire after a thirty-second timeout.")] },
  { id:"direct-retention",category:"direct",query:"Audit entries retention",expected:[p("docs/ledger.md","Audit entries expire after ninety days.")] },
  { id:"direct-rollback",category:"direct",query:"Rollbacks restore previous artifact",expected:[p("docs/deploy.md","Rollbacks restore the previous artifact without rebuilding it.")] },
  { id:"direct-backups",category:"direct",query:"SQLite database backups",expected:[p("docs/storage.md","The metadata database uses SQLite; backups are written daily.")] },
  { id:"direct-token",category:"direct",query:"Access token expiration",expected:[p("docs/identity.md","The access token expires after one hour.")] },
  { id:"direct-plugin",category:"direct",query:"Untrusted plugin execution approval",expected:[p("docs/extensions.md","Untrusted plugin execution requires a separate approval.")] },
  { id:"paraphrase-isolation",category:"paraphrase",query:"Are remote connections confined?",expected:[p("docs/runner.md","Workers use separate filesystem sandboxes; outbound network traffic is blocked.")] },
  { id:"paraphrase-release",category:"paraphrase",query:"What initiates rollout of editions?",expected:[p("docs/deploy.md","A signed version tag triggers a package publication.")] },
  { id:"paraphrase-log",category:"paraphrase",query:"Where are modifications journaled?",expected:[p("docs/ledger.md","Every file edit is written to an append-only audit log.")] },
  { id:"paraphrase-cache",category:"paraphrase",query:"What makes an obsolete stored build unusable?",expected:[p("docs/storage.md","A checksum mismatch invalidates a cached artifact.")] },
  { id:"paraphrase-consent",category:"paraphrase",query:"Must someone give consent for destructive upkeep?",expected:[p("docs/runner.md","An operator must explicitly approve destructive maintenance commands.")] },
  { id:"paraphrase-failure",category:"paraphrase",query:"How are faults quantified?",expected:[p("docs/observability.md","Errors increment a counter with a stable failure code.")] },
  { id:"cross-retention",category:"multi-source",query:"How long do audit entries and access tokens last?",expected:[
      p("docs/ledger.md","Audit entries expire after ninety days."),
      p("docs/identity.md","The access token expires after one hour."),
  ] },
  { id:"cross-approval",category:"multi-source",query:"What approval is needed for destructive commands and untrusted plugins?",expected:[
      p("docs/runner.md","An operator must explicitly approve destructive maintenance commands."),
      p("docs/extensions.md","Untrusted plugin execution requires a separate approval."),
  ] },
  { id:"cross-lifetime",category:"multi-source",query:"What are job timeout and token expiration?",expected:[
      p("docs/runner.md","Jobs expire after a thirty-second timeout."),
      p("docs/identity.md","The access token expires after one hour."),
  ] },
  { id:"negative-redis",category:"hard-negative",query:"Redis cache eviction policy",expected:[],expectedAbstention:"no-match" },
  { id:"negative-audit-encryption",category:"hard-negative",query:"Audit log encryption algorithm",expected:[],expectedAbstention:"no-match" },
  { id:"negative-cloud",category:"hard-negative",query:"AWS deployment region",expected:[],expectedAbstention:"no-match" },
  { id:"negative-kubernetes",category:"hard-negative",query:"Kubernetes ingress certificates",expected:[],expectedAbstention:"no-match" },
  { id:"negative-nontech",category:"out-of-domain",query:"Orchid fertilizer schedule",expected:[],expectedAbstention:"no-match" },
  { id:"negative-weather",category:"out-of-domain",query:"Monsoon rainfall forecast",expected:[],expectedAbstention:"no-match" },
  { id:"denied-identity",category:"denied",query:"Authentication credential flow",expected:[],rejectedPath:"docs/identity.md",expectedAbstention:"rejected" },
];
