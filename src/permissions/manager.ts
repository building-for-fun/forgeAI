
import { terminal } from "../cli/terminal";
import type { ForgeTool } from "../tools/types";

export type ApprovalRequest = {
  tool: string;
  preview: string;
};

export type ApprovalHandler = (
  request: ApprovalRequest
) => Promise<boolean>;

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
      if (tool.autoApprove?.(args)) {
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

      return this.approve({
        tool: tool.name,
        preview,
      });
    }

    default:
      return false;
  }
}
}
