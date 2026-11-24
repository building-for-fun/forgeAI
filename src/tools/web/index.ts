import type { ForgeTool } from "../types";

import { webFetch } from "./web-fetch.tool";

export const webTools: ForgeTool[] = [webFetch];
