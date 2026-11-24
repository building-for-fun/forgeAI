import type { ForgeTool } from "../types";

import { runCommand } from "./run-command.tool";

export const shellTools: ForgeTool[] = [runCommand];
