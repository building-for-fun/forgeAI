import type { ForgeTool } from "../types";

import { runAgent } from "./run-agent.tool";
import { useSkill } from "./use-skill.tool";

export const extensionTools: ForgeTool[] = [useSkill, runAgent];
