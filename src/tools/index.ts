
import { PermissionManager } from "../permissions/manager";
import { projectTrust } from "../permissions/trust";
import { ToolRegistry } from "./registry";

import { filesystemTools } from "./filesystem";
import { gitTools } from "./git";
import { diagnosticsTools } from "./diagnostics";
import { lspTools } from "./lsp";
import { shellTools } from "./shell";
import { todoTools } from "./todo";
import { webTools } from "./web";
import { extensionTools } from "./extensions";
import { repoMapTools } from "./repomap";
import { graphTools } from "./graph";

export const toolRegistry = new ToolRegistry(
  new PermissionManager(undefined, projectTrust())
);

const builtinTools = [
  ...filesystemTools,
  ...gitTools,
  ...diagnosticsTools,
  ...lspTools,
  ...shellTools,
  ...todoTools,
  ...webTools,
  ...extensionTools,
  ...repoMapTools,
  ...graphTools,
];

for (const tool of builtinTools) {
  toolRegistry.register(tool);
}
