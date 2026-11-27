import type { ForgeTool } from "../types";

import { lsp } from "./lsp.tool";
import { lspRename } from "./lsp-rename.tool";

export const lspTools: ForgeTool[] = [lsp, lspRename];
