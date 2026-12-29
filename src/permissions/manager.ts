
import { terminal } from "../cli/terminal";
import type { ForgeTool } from "../tools/types";
import type { ProjectTrust } from "./trust";
import { evaluateRules, subjectOf, type RuleMatch } from "./rules";
import { DESKTOP_AUTO_WRITE_TOOL_SET, DESKTOP_REVIEW_WRITE_TOOL_SET } from "./desktop-policy";

export type ApprovalRequest = {
  tool: string;
  preview: string;
  // Optional overrides for non-tool prompts such as project trust.
  heading?: string;
  hint?: string;
  // Text the user may edit before approving (for example a command).
  editable?: string;
};

// "always" approves and remembers the grant for this session.
// { edit } rejects this call and proposes a replacement for review.
// "yolo" approves like a blanket --yes flag: nothing is remembered and the
// audit log records it as yolo rather than a personal decision.
export type ApprovalDecision = boolean | "always" | "yolo" | { edit: string };

// How a call was decided; recorded in the audit log.
export type AuthVia =
  | "read"
  | "rule-allow"
  | "rule-deny"
  | "policy-deny"
  | "auto"
  | "yolo"
  | "grant"
  | "user"
  | "user-always"
  | "user-deny"
  | "user-edit"
  | "no-preview";

export type AuthResult = {
  allowed: boolean;
  via: AuthVia;
  // Rule that decided (or forced a prompt for) the call.
  rule?: string;
  // Replacement text the user typed instead of approving as proposed.
  edited?: string;
};

export type WritePolicy = "review" | "auto";

export type ApprovalHandler = (
  request: ApprovalRequest
) => Promise<ApprovalDecision>;

async function terminalApproval(
  request: ApprovalRequest
): Promise<boolean> {
  console.log(
    `\n[Forge] Approval required: ${request.tool}`
  );

  return terminal.confirm(request.preview);
}

export class PermissionManager {
  constructor(
  private approve: ApprovalHandler = terminalApproval,
  // Without a trust store (tests), behave as a trusted project.
  private readonly trust?: ProjectTrust
) {}

  private yolo = false;
  private writePolicy?: WritePolicy;

  /** A caller can require review or enable trusted automatic file edits. */
  setWritePolicy(policy?: WritePolicy): void { this.writePolicy = policy; }
  // Grants made while the project is untrusted last for the session.
  private readonly sessionGrants = new Set<string>();

  isTrusted(): boolean {
    return this.trust ? this.trust.isTrusted() : true;
  }

  private hasGrant(key: string): boolean {
    return (
      this.sessionGrants.has(key) ||
      (this.trust ? this.trust.hasGrant(key) : false)
    );
  }

  private addGrant(key: string): void {
    if (this.trust && this.trust.isTrusted()) {
      this.trust.addGrant(key);
    } else {
      this.sessionGrants.add(key);
    }
  }

  // Auto-approval is a trusted-project privilege.
  setYolo(enabled: boolean): void {
    this.yolo = enabled && this.isTrusted();
  }

  isYolo(): boolean {
    return this.yolo && this.isTrusted();
  }

  getGrants(): string[] {
    return [
      ...new Set([
        ...(this.trust?.grants() ?? []),
        ...this.sessionGrants,
      ]),
    ];
  }

  clearGrants(): void {
    this.sessionGrants.clear();
    this.trust?.clearGrants();
  }

  setApprovalHandler(handler: ApprovalHandler): void {
    this.approve = handler;
  }

  // Deny rules apply to every tool, even read-only ones and under /yolo.
  evaluate(tool: ForgeTool, args: unknown): RuleMatch | null {
    const cwd = process.cwd();
    const subject = subjectOf(tool.name, args, cwd);

    return evaluateRules(
      subject,
      cwd,
      this.trust?.root ?? cwd,
      this.isTrusted()
    );
  }

  async authorize(
    tool: ForgeTool,
    args: unknown,
    preparedPreview?: string
  ): Promise<boolean> {
    return (await this.authorizeDetailed(tool, args, preparedPreview)).allowed;
  }

  async authorizeDetailed(
    tool: ForgeTool,
    args: unknown,
    preparedPreview?: string
  ): Promise<AuthResult> {
    if (tool.access === "execute") {
      console.log(`[Forge] Execution denied by policy: ${tool.name}`);
      return { allowed: false, via: "policy-deny" };
    }

    const match = this.evaluate(tool, args);

    if (match?.decision === "deny") {
      console.log(`[Forge] ${tool.name}: denied by rule (${match.rule})`);
      return { allowed: false, via: "rule-deny", rule: match.rule };
    }

    if (tool.access === "read") {
      return { allowed: true, via: "read" };
    }

    if (tool.access !== "write") {
      return { allowed: false, via: "policy-deny" };
    }

    if (this.writePolicy === "review" && !DESKTOP_REVIEW_WRITE_TOOL_SET.has(tool.name)) {
      return { allowed: false, via: "policy-deny" };
    }
    if (this.writePolicy === "auto" && !DESKTOP_AUTO_WRITE_TOOL_SET.has(tool.name)) {
      return { allowed: false, via: "policy-deny" };
    }
    const mustAsk = match?.decision === "ask";
    const ruleAllowed = match?.decision === "allow";

    if (!mustAsk && this.writePolicy === "auto" && this.isTrusted()) {
      return { allowed: true, via: "auto" };
    }
    // Explicit review (and auto in an untrusted workspace) cannot inherit grants.
    if (!mustAsk && this.writePolicy === undefined) {
      if (ruleAllowed) {
        return { allowed: true, via: "rule-allow", rule: match?.rule };
      }

      if (this.isTrusted()) {
        if (this.yolo) return { allowed: true, via: "yolo" };
        if (tool.autoApprove?.(args)) return { allowed: true, via: "auto" };
      }

      const key = tool.permissionKey?.(args) ?? tool.name;

      if (this.hasGrant(key)) return { allowed: true, via: "grant" };
    }

    const preview = preparedPreview ?? tool.preview?.(args);

    if (!preview?.trim()) {
      console.log(`[Forge] Missing write preview: ${tool.name}`);
      return { allowed: false, via: "no-preview" };
    }

    const decision = await this.approve({
      tool: tool.name,
      preview: mustAsk ? `[${match?.rule}]\n\n${preview}` : preview,
      editable: tool.editable?.text(args),
    });

    if (this.writePolicy && decision !== true && decision !== false) {
      return { allowed: false, via: "user-deny", rule: mustAsk ? match?.rule : undefined };
    }
    if (typeof decision === "object") {
      return { allowed: false, via: "user-edit", edited: decision.edit };
    }

    if (decision === "always" && !mustAsk) {
      this.addGrant(tool.permissionKey?.(args) ?? tool.name);
    }

    return {
      allowed: decision !== false,
      via:
        decision === false
          ? "user-deny"
          : decision === "yolo"
            ? "yolo"
          : decision === "always" && !mustAsk
            ? "user-always"
            : "user",
      rule: mustAsk ? match?.rule : undefined,
    };
  }
}
