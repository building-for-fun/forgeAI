/**
 * Desktop's deliberately narrow tool policy.
 *
 * The native bridge independently constructs a matching allowlist in Rust.
 * Keep these lists in sync: the Rust list is the renderer-independent gate,
 * while these sets constrain the shared Forge permission and approval layers.
 */
export const DESKTOP_FILE_READ_TOOLS = [
  "read_file",
  "list_files",
  "glob_files",
  "search_files",
] as const;

export const DESKTOP_CODING_READ_TOOLS = [
  "git_status",
  "git_diff",
  "git_log",
  "repo_map",
  "graph_query",
] as const;

export const DESKTOP_FILE_WRITE_TOOLS = [
  "create_file",
  "edit_file",
  "multi_edit_file",
] as const;

// Fetching a public page is read-like, but the existing Forge tool is
// deliberately permission-gated. Desktop exposes it only through Edit · ask.
export const DESKTOP_APPROVAL_ONLY_TOOLS = ["web_fetch"] as const;

export const DESKTOP_ALLOWED_TOOLS = [
  ...DESKTOP_FILE_READ_TOOLS,
  ...DESKTOP_CODING_READ_TOOLS,
  ...DESKTOP_FILE_WRITE_TOOLS,
  ...DESKTOP_APPROVAL_ONLY_TOOLS,
] as const;

export const DESKTOP_REVIEW_WRITE_TOOLS = [
  ...DESKTOP_FILE_WRITE_TOOLS,
  ...DESKTOP_APPROVAL_ONLY_TOOLS,
] as const;

export const DESKTOP_AUTO_WRITE_TOOLS = [...DESKTOP_FILE_WRITE_TOOLS] as const;

export const DESKTOP_ALLOWED_TOOL_SET = new Set<string>(DESKTOP_ALLOWED_TOOLS);
export const DESKTOP_REVIEW_WRITE_TOOL_SET = new Set<string>(DESKTOP_REVIEW_WRITE_TOOLS);
export const DESKTOP_AUTO_WRITE_TOOL_SET = new Set<string>(DESKTOP_AUTO_WRITE_TOOLS);
