import type { ForgeTool } from "../types";

import { bgOutput, bgStart, bgStop } from "./background.tool";
import { runCommand } from "./run-command.tool";

export const shellTools: ForgeTool[] = [runCommand, bgStart, bgOutput, bgStop];
