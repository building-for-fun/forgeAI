
import type { ForgeTool } from "../types";

import { gitStatus } from "./status.tool";
import { gitDiff } from "./diff.tool";

export const gitTools: ForgeTool[] = [
  gitStatus,
  gitDiff,
];
