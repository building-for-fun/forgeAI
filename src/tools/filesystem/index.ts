
import type { ForgeTool } from "../types";

import { readFile } from "./read-file.tool";
import { listFiles } from "./list-files.tool";
import { searchFiles } from "./search-files.tool";
import { createFile } from "./create-file.tool";

export const filesystemTools: ForgeTool[] = [
  readFile,
  listFiles,
  searchFiles,
  createFile,
];
