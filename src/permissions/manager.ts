
import { stdin, stdout } from "node:process";
import { createInterface } from "node:readline/promises";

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
  if (!stdin.isTTY || !stdout.isTTY) {
    return false;
  }

  console.log(`\n[Forge] Approval required: ${request.tool}`);
  console.log("\n" + request.preview);

  const rl = createInterface({
    input: stdin,
    output: stdout,
  });

  try {
    const answer = await rl.question(
      "\nApply this operation? Type yes to approve: "
    );

    return answer.trim().toLowerCase() === "yes";
  } finally {
    rl.close();
  }
}

export class PermissionManager {
  constructor(
    private readonly approve: ApprovalHandler = terminalApproval
  ) {}

  async authorize(
    tool: ForgeTool,
    args: unknown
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
        if (!tool.preview) {
          console.log(
            `[Forge] Missing write preview: ${tool.name}`
          );
          return false;
        }

        const preview = tool.preview(args);

        if (!preview.trim()) {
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
