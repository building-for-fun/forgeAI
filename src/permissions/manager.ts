
import { terminal } from "../cli/terminal";
import type { ForgeTool } from "../tools/types";

export type ApprovalRequest = {
  tool: string;
  preview: string;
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
  private approve: ApprovalHandler = terminalApproval
) {}

  private yolo = false;
  private readonly grants = new Set<string>();

  setYolo(enabled: boolean): void {
    this.yolo = enabled;
  }

  isYolo(): boolean {
    return this.yolo;
  }

  getGrants(): string[] {
    return [...this.grants];
  }

  clearGrants(): void {
    this.grants.clear();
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
      if (this.yolo || tool.autoApprove?.(args)) {
        return true;
      }

      const grantKey =
        tool.permissionKey?.(args) ?? tool.name;

      if (this.grants.has(grantKey)) {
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
        this.grants.add(grantKey);
      }

      return decision !== false;
    }

    default:
      return false;
  }
}
}
