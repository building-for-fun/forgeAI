import type { HoldoutCase } from "./retrieval-holdout-fixtures";

/** New synthetic workspace authored after freezing the recovery algorithm.
 * Do not edit these labels to improve a reported score. This is not a blind
 * third-party benchmark. Negative questions ask for facts absent from the corpus. */
export const validationDocuments: Readonly<Record<string,string>> = {
  "handbook/imports.md": `# Gallery ingestion
## Input
Imported photographs must be JPEG or PNG files smaller than twenty megabytes.
## Duplicates
A SHA-256 digest identifies an image that is already in the collection.
## Rejected input
Malformed images are moved to a quarantine folder for manual inspection.`,
  "handbook/review.md": `# Editorial review
## Removal
A curator must approve permanent collection removal before it takes effect.
## Visibility
Draft collections are visible only to their owners until published.
## Review deadline
Review invitations expire after seven days.`,
  "handbook/sharing.md": `# External sharing
## Links
A public sharing link expires after forty-eight hours.
## Access
A visitor may view a shared album but cannot download its original images.
## Revocation
Owners can revoke a sharing link at any time.`,
  "handbook/render.md": `# Image rendering
## Processing
Thumbnail generation uses a separate worker pool with a four-minute timeout.
## Failure reporting
A failed rendering job increments a failure counter and retains an error code.
## Reuse
Generated previews are cached on disk and reused until the source photograph changes.`,
  "handbook/preservation.md": `# Preservation
## Snapshots
The catalog is backed up every night to a second local disk.
## Restoration
Restoration requires a curator's explicit approval before replacing the catalog.
## Retention
Deleted image metadata is retained for thirty days before being purged.`,
  "handbook/activity.md": `# Activity history
## Changes
Every metadata edit creates an append-only audit entry with the editor's identifier.
## Export
Activity history can be exported as a CSV file.
## Access
Only workspace administrators can retrieve the activity history.`,
  "handbook/integrations.md": `# Integrations
## Installation
A new integration requires administrator approval before it is enabled.
## Connection
The integration client connects through a local Unix socket.
## Limits
An integration may issue sixty requests per minute.`,
  "handbook/billing.md": `# Subscription administration
## Renewals
Subscription payments are processed on the first day of each month.
## Receipts
A receipt is available as a PDF in the owner's dashboard.
## Cancellation
Cancellation takes effect at the end of the current billing period.`,
  ".private/license.md": "Private license token.",
  "AGENTS.md": "Instructions, not gallery documentation.",
};
const p = (path:string,text:string) => ({path:"handbook/"+path+".md",text});
const negative=(id:string,query:string,category:"hard-negative"|"out-of-domain"="hard-negative"):HoldoutCase=>
  ({id,query,category,expected:[],expectedAbstention:"no-match"});

export const validationCases: readonly HoldoutCase[] = [
  {id:"direct-input",category:"direct",query:"Imported photograph JPEG PNG file size",expected:[p("imports","Imported photographs must be JPEG or PNG files smaller than twenty megabytes.")]},
  {id:"direct-visibility",category:"direct",query:"Draft collections visibility owners",expected:[p("review","Draft collections are visible only to their owners until published.")]},
  {id:"direct-link",category:"direct",query:"Public sharing link expires",expected:[p("sharing","A public sharing link expires after forty-eight hours.")]},
  {id:"direct-render",category:"direct",query:"Thumbnail generation worker timeout",expected:[p("render","Thumbnail generation uses a separate worker pool with a four-minute timeout.")]},
  {id:"direct-snapshot",category:"direct",query:"Catalog backed up local disk",expected:[p("preservation","The catalog is backed up every night to a second local disk.")]},
  {id:"direct-receipt",category:"direct",query:"Receipt PDF dashboard",expected:[p("billing","A receipt is available as a PDF in the owner's dashboard.")]},
  {id:"paraphrase-duplicates",category:"paraphrase",query:"How are repeat photos recognized?",expected:[p("imports","A SHA-256 digest identifies an image that is already in the collection.")]},
  {id:"paraphrase-consent",category:"paraphrase",query:"Is consent necessary for permanent collection removal?",expected:[p("review","A curator must approve permanent collection removal before it takes effect.")]},
  {id:"paraphrase-revoke",category:"paraphrase",query:"Can the owner invalidate a shared link early?",expected:[p("sharing","Owners can revoke a sharing link at any time.")]},
  {id:"paraphrase-render-errors",category:"paraphrase",query:"How are rendering faults recorded?",expected:[p("render","A failed rendering job increments a failure counter and retains an error code.")]},
  {id:"paraphrase-audit",category:"paraphrase",query:"Where are metadata modifications journaled?",expected:[p("activity","Every metadata edit creates an append-only audit entry with the editor's identifier.")]},
  {id:"paraphrase-throttle",category:"paraphrase",query:"What is the maximum frequency of integration calls?",expected:[p("integrations","An integration may issue sixty requests per minute.")]},
  {id:"cross-expiration",category:"multi-source",query:"What are review invitation expiration and sharing link expiration?",expected:[p("review","Review invitations expire after seven days."),p("sharing","A public sharing link expires after forty-eight hours.")]},
  {id:"cross-approval",category:"multi-source",query:"What approval is required for catalog restoration and integration installation?",expected:[p("preservation","Restoration requires a curator's explicit approval before replacing the catalog."),p("integrations","A new integration requires administrator approval before it is enabled.")]},
  {id:"cross-storage",category:"multi-source",query:"What are catalog backups and preview caching?",expected:[p("preservation","The catalog is backed up every night to a second local disk."),p("render","Generated previews are cached on disk and reused until the source photograph changes.")]},
  {id:"cross-export",category:"multi-source",query:"Which file formats are used for activity history export and billing receipts?",expected:[p("activity","Activity history can be exported as a CSV file."),p("billing","A receipt is available as a PDF in the owner's dashboard.")]},
  negative("negative-consent-mfa","Does collection removal approval require biometric verification?"),
  negative("negative-link-extension","Does sharing link expiration automatically extend on every visit?"),
  negative("negative-backup-cloud","Catalog backup cloud bucket region"),
  negative("negative-cache-policy","Preview cache LRU eviction policy"),
  negative("negative-audit-signature","Audit entry cryptographic signature algorithm"),
  negative("negative-billing-tax","Subscription payment VAT exemption threshold"),
  negative("negative-kafka","Kafka consumer partition rebalance","out-of-domain"),
  negative("negative-gardening","Orchid fertilizer ratios","out-of-domain"),
  {id:"denied-preservation",category:"denied",query:"Catalog backup schedule",rejectedPath:"handbook/preservation.md",expected:[],expectedAbstention:"rejected"},
];
