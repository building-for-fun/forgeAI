
import { ToolRegistry } from "./registry";

import { filesystemTools } from "./filesystem";
import { gitTools } from "./git";
import { shellTools } from "./shell";

export const toolRegistry = new ToolRegistry();

const builtinTools = [
  ...filesystemTools,
  ...gitTools,
  ...shellTools,
];

for (const tool of builtinTools) {
  toolRegistry.register(tool);
}
