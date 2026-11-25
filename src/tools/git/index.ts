
import type { ForgeTool } from "../types";

import { gitStatus } from "./status.tool";
import { gitDiff } from "./diff.tool";
import { gitLog } from "./log.tool";
import { gitBranch, gitCommit, gitPush } from "./write.tool";
import { ghPrCreate, ghView } from "./gh.tool";

export const gitTools: ForgeTool[] = [
  gitStatus,
  gitDiff,
  gitLog,
  gitCommit,
  gitBranch,
  gitPush,
  ghView,
  ghPrCreate,
];
