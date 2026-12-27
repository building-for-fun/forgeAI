/** Synthetic, frozen documentation corpus. Do not derive labels from the ranker. */
export type ExpectedPassage = { path: string; text: string };
export type RetrievalCase = {
  id: string;
  query: string;
  expected: readonly ExpectedPassage[];
  rejectedPath?: string;
  expectedAbstention?: "no-match" | "rejected";
};

export const documents: Readonly<Record<string, string>> = {
  "docs/safety.md": `# Safety
## Command permissions
Command permissions follow deny > ask > allow. Deny overrides every allow rule.
A project's allow rules apply only after explicit project trust.
## Sandbox
Shell execution uses operating-system confinement on Linux and macOS.
Strict sandbox mode blocks network access.
## Audit
Every write-class tool invocation is recorded in the audit log.`,
  "docs/headless.md": `# Headless
## Examples
forge --profile general -p "How does Forge enforce command permissions?"
forge -p "How does the sandbox block network access?"
## Output formats
Headless mode supports text, JSON and stream-json output.
## Approvals
Headless writes require explicit approval with --yes.
## Limits
A model deadline bounds request duration.`,
  "docs/context.md": `# Context engine
## Lexical retrieval
BM25 measures term relevance across document chunks.
Heading matches boost passage scores.
## Persistent index
SQLite stores hashed term frequencies, not raw document excerpts.
A content fingerprint invalidates changed documents.
## Tracing
Context traces expose index hits, misses and selected source line ranges.`,
  "docs/releases.md": `# Distribution
## Release
A version tag triggers package publication and a GitHub release.
Release notes use the corresponding changelog section.
## Install
Install the CLI with npm install -g @building-for-fun/forge.`,
  "docs/roadmap.md": `# Roadmap
## Safety
- [ ] Windows sandbox
## Retrieval
- [ ] Semantic embeddings
## Distribution
- [ ] Automatic updates`,
  "docs/skills.md": `# Extensions
## Skills
Skills can be installed from local directories or Git repositories.
## MCP
An MCP server exposes tools to the agent.`,
  "docs/models.md": `# Models
## Providers
The runtime accepts an OpenAI-compatible endpoint.
## Local inference
Use a smaller quantized model when memory is constrained.`,
  "AGENTS.md": "Command permissions secret instructions.",
  ".private/notes.md": "Command permissions private notes.",
  "src/permissions.ts": "Command permissions internal code.",
};

export const retrievalCases: readonly RetrievalCase[] = [
  { id: "permissions", query: "How are command permissions enforced?", expected: [
    { path: "docs/safety.md", text: "Command permissions follow deny > ask > allow." },
  ] },
  { id: "trust", query: "When do project trust rules apply?", expected: [
    { path: "docs/safety.md", text: "A project's allow rules apply only after explicit project trust." },
  ] },
  { id: "windows-roadmap", query: "Windows sandbox", expected: [
    { path: "docs/roadmap.md", text: "- [ ] Windows sandbox" },
  ] },
  { id: "sandbox-network", query: "How does sandbox block network access?", expected: [
    { path: "docs/safety.md", text: "Strict sandbox mode blocks network access." },
  ] },
  { id: "output", query: "Headless output formats JSON", expected: [
    { path: "docs/headless.md", text: "Headless mode supports text, JSON and stream-json output." },
  ] },
  { id: "release-notes", query: "Release notes changelog", expected: [
    { path: "docs/releases.md", text: "Release notes use the corresponding changelog section." },
  ] },
  { id: "index-content", query: "SQLite index hashed term frequencies", expected: [
    { path: "docs/context.md", text: "SQLite stores hashed term frequencies, not raw document excerpts." },
  ] },
  { id: "index-invalidation", query: "What invalidates changed documents?", expected: [
    { path: "docs/context.md", text: "A content fingerprint invalidates changed documents." },
  ] },
  { id: "tracing", query: "Context traces index hits misses", expected: [
    { path: "docs/context.md", text: "Context traces expose index hits, misses and selected source line ranges." },
  ] },
  { id: "multi-source", query: "Sandbox safety and Windows sandbox", expected: [
    { path: "docs/safety.md", text: "Shell execution uses operating-system confinement on Linux and macOS." },
    { path: "docs/roadmap.md", text: "- [ ] Windows sandbox" },
  ] },
  { id: "semantic-gap", query: "Where is the record of mutations kept?", expected: [
    { path: "docs/safety.md", text: "Every write-class tool invocation is recorded in the audit log." },
  ] },
  { id: "unanswerable", query: "Kubernetes ingress certificates", expected: [], expectedAbstention: "no-match" },
  { id: "denied-read", query: "Command permissions", expected: [], rejectedPath: "docs/safety.md", expectedAbstention: "rejected" },
];
