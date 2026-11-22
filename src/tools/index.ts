
import { ToolRegistry } from "./registry";

import { filesystemTools } from "./filesystem";
import { gitTools } from "./git";

export const toolRegistry = new ToolRegistry();

const builtinTools = [
  ...filesystemTools,
  ...gitTools,
];

for (const tool of builtinTools) {
  toolRegistry.register(tool);
}
