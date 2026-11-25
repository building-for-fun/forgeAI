
import type { ForgeTool } from "../types";

import { readFile } from "./read-file.tool";
import { listFiles } from "./list-files.tool";
import { globFiles } from "./glob-files.tool";
import { searchFiles } from "./search-files.tool";
import { createFile } from "./create-file.tool";
import { editFile } from "./edit-file.tool";
import { multiEditFile } from "./multi-edit-file.tool";
import { deleteFile } from "./delete-file.tool";

export const filesystemTools: ForgeTool[] = [
  readFile,
  listFiles,
  globFiles,
  searchFiles,
  createFile,
  editFile,
  multiEditFile,
  deleteFile,
];
