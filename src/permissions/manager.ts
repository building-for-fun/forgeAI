
import { terminal } from "../cli/terminal";
import type { ForgeTool } from "../tools/types";
import type { ProjectTrust } from "./trust";

export type ApprovalRequest = {
  tool: string;
  preview: string;
  // Optional overrides for non-tool prompts such as project trust.
  heading?: string;
  hint?: string;
};

// "always" approves and remembers the grant for this session.
export type ApprovalDecision = boolean | "always";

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

  async authorize(
  tool: ForgeTool,
  args: unknown,
  preparedPreview?: string
): Promise<boolean> {
  switch (tool.access) {
    case "read":
      return true;

    case "execute":
      console.log(
        `[Forge] Execution denied by policy: ${tool.name}`
      );
      return false;

    case "write": {
      if (
        this.isTrusted() &&
        (this.yolo || tool.autoApprove?.(args))
      ) {
        return true;
      }

      const grantKey =
        tool.permissionKey?.(args) ?? tool.name;

      if (this.hasGrant(grantKey)) {
        return true;
      }

      const preview =
        preparedPreview ?? tool.preview?.(args);

      if (!preview?.trim()) {
        console.log(
          `[Forge] Missing write preview: ${tool.name}`
        );
        return false;
      }

      const decision = await this.approve({
        tool: tool.name,
        preview,
      });

      if (decision === "always") {
        this.addGrant(grantKey);
      }

      return decision !== false;
    }

    default:
      return false;
  }
}
}
