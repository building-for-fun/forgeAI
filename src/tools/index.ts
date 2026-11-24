
import { ToolRegistry } from "./registry";

import { filesystemTools } from "./filesystem";
import { gitTools } from "./git";
import { shellTools } from "./shell";
import { todoTools } from "./todo";
import { webTools } from "./web";

export const toolRegistry = new ToolRegistry();

const builtinTools = [
  ...filesystemTools,
  ...gitTools,
  ...shellTools,
  ...todoTools,
  ...webTools,
];

for (const tool of builtinTools) {
  toolRegistry.register(tool);
}
