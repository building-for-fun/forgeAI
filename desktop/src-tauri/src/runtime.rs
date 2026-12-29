use serde::Deserialize;
use serde_json::Value;
use std::io::{self, BufRead};

pub const GENERAL_READ_TOOLS: &str =
    "read_file,list_files,glob_files,search_files";
pub const CODING_READ_TOOLS: &str =
    "read_file,list_files,glob_files,search_files,git_status,git_diff,git_log,repo_map,graph_query";
pub const GENERAL_REVIEW_TOOLS: &str =
    "read_file,list_files,glob_files,search_files,create_file,edit_file,multi_edit_file,web_fetch";
pub const CODING_REVIEW_TOOLS: &str =
    "read_file,list_files,glob_files,search_files,git_status,git_diff,git_log,repo_map,graph_query,create_file,edit_file,multi_edit_file,web_fetch";
pub const GENERAL_AUTO_TOOLS: &str =
    "read_file,list_files,glob_files,search_files,create_file,edit_file,multi_edit_file";
pub const CODING_AUTO_TOOLS: &str =
    "read_file,list_files,glob_files,search_files,git_status,git_diff,git_log,repo_map,graph_query,create_file,edit_file,multi_edit_file";

#[derive(Deserialize, Default, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum PermissionMode { #[default] ReadOnly, Edit, Auto }
pub const EXPERIMENTS: [&str; 4] = [
    "FORGE_TASK_PLANNING", "FORGE_CITATION_VERIFY", "FORGE_DISCOVERY_EXPAND", "FORGE_TOOL_RECOVERY",
];

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Request {
    pub chat_id: String,
    pub prompt: String,
    pub profile: String,
    pub model: String,
    pub intelligent: bool,
    #[serde(default)]
    pub quick: bool,
    #[serde(default)]
    pub permission: PermissionMode,
}

pub fn valid_session(id: &str) -> bool {
    id.len() == 8 && id.bytes().all(|b| b.is_ascii_hexdigit())
}

impl Request {
    pub fn validate(&self) -> Result<(), String> {
        if self.chat_id.is_empty() || self.chat_id.len() > 64 ||
            !self.chat_id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-') {
            return Err("Invalid chat ID.".into());
        }
        if self.prompt.trim().is_empty() || self.prompt.len() > 128_000 {
            return Err("Enter a nonempty prompt (maximum 128 KB).".into());
        }
        if !matches!(self.profile.as_str(), "general" | "code") {
            return Err("Unknown profile.".into());
        }
        if !self.model.is_empty() && (self.model.len() > 128 ||
            !self.model.as_bytes()[0].is_ascii_alphanumeric() ||
            !self.model.bytes().all(|b| b.is_ascii_alphanumeric() || b"_.:/-".contains(&b))) {
            return Err("Invalid model name.".into());
        }
        Ok(())
    }

    pub fn validate_workspace(&self, has_workspace: bool) -> Result<(), String> {
        if !has_workspace && self.profile != "general" {
            return Err("Choose a workspace before using Coding mode.".into());
        }
        Ok(())
    }

    pub fn interactive_approval(&self, has_workspace: bool) -> bool {
        !self.quick && if has_workspace {
            self.permission != PermissionMode::ReadOnly
        } else {
            self.profile == "general" && self.permission == PermissionMode::Edit
        }
    }

    fn allowed_tools(&self, has_workspace: bool) -> &'static str {
        if self.quick {
            return "";
        }
        if !has_workspace {
            return match (self.profile.as_str(), self.permission) {
                ("general", PermissionMode::Edit) => "web_fetch",
                _ => "",
            };
        }

        match (self.profile.as_str(), self.permission) {
            ("general", PermissionMode::ReadOnly) => GENERAL_READ_TOOLS,
            ("code", PermissionMode::ReadOnly) => CODING_READ_TOOLS,
            ("general", PermissionMode::Edit) => GENERAL_REVIEW_TOOLS,
            ("code", PermissionMode::Edit) => CODING_REVIEW_TOOLS,
            ("general", PermissionMode::Auto) => GENERAL_AUTO_TOOLS,
            ("code", PermissionMode::Auto) => CODING_AUTO_TOOLS,
            _ => GENERAL_READ_TOOLS,
        }
    }

    pub fn args(&self, session: Option<&str>, has_workspace: bool) -> Result<Vec<String>, String> {
        self.validate()?;
        self.validate_workspace(has_workspace)?;
        let mut args: Vec<String> = [
            "-p", "--output-format", "stream-json", "--trace-context",
            "--profile", &self.profile, "--allowed-tools", self.allowed_tools(has_workspace),
            "--max-turns", if self.quick || (!has_workspace && self.permission != PermissionMode::Edit) { "1" } else { "8" },
        ].iter().map(|s| s.to_string()).collect();

        if self.interactive_approval(has_workspace) {
            args.extend(["--approval-stream".into(), (if self.permission==PermissionMode::Auto {"auto"} else {"review"}).into()]);
        }

        let mode_prompt = if self.profile == "code" {
            "Current mode: Coding. Use repo_map to orient in the codebase, and use git_status, git_diff or git_log when repository state/history is relevant. graph_query is available when the project has a graph. These code-intelligence tools are read-only. Do not assume shell, diagnostics, language-server processes, Git writes or arbitrary integrations are available."
        } else if has_workspace {
            "Current mode: General. Help with everyday tasks, research, planning and writing; inspect workspace files only when relevant. Do not assume access to Git metadata, repository maps or code graphs in this mode."
        } else {
            "Current mode: General (standalone). Help with everyday tasks, research, planning and writing. No workspace is selected, so do not claim to inspect local files or project state. Public web fetch is available only when separately enabled by the current permission."
        };

        let permission_prompt = if self.quick {
            "Current turn: Chat only. Answer directly and concisely without tools. Do not claim to inspect files or current project state."
        } else if !has_workspace {
            match self.permission {
                PermissionMode::ReadOnly =>
                    "Current permission: Read-only. No workspace is selected, so answer directly without filesystem or project tools.",
                PermissionMode::Edit =>
                    "Current permission: Edit · ask. No workspace is selected; public web fetch is the only available tool and each fetch requires separate user approval. Workspace file tools are unavailable.",
                PermissionMode::Auto =>
                    "Current permission: Auto · file edits. No workspace is selected, so no file or web tools are available. Select and trust a workspace before using automatic file edits.",
            }
        } else {
            match self.permission {
                PermissionMode::ReadOnly =>
                    "Current permission: Read-only. Use only the read tools offered for this mode. File changes and public web fetching are not available.",
                PermissionMode::Edit =>
                    "Current permission: Edit · ask. Each file create/edit and each public web fetch requires a separate user approval. Do not claim the operation succeeded until the tool returns success. Shell and Git write tools are unavailable.",
                PermissionMode::Auto =>
                    "Current permission: Auto · file edits. Ordinary file writes may be applied automatically only in a trusted workspace; existing deny/ask rules still apply. Public web fetching is not available in Auto mode. Shell and Git write tools are unavailable.",
            }
        };
        let desktop_prompt = format!("{mode_prompt}\n\n{permission_prompt}");
        args.extend(["--append-system-prompt".into(), desktop_prompt]);

        if !self.model.is_empty() {
            args.extend(["--model".into(), self.model.clone()]);
        }
        if let Some(id) = session {
            if !valid_session(id) { return Err("Invalid saved session ID.".into()); }
            args.extend(["--resume".into(), id.into()]);
        }
        // Prompt is passed over stdin, never as a CLI flag.
        Ok(args)
    }
}

// Bound each NDJSON record; discard a malformed/oversized line and continue.
// Reading complete byte lines preserves multi-byte UTF-8 across buffer chunks.
pub fn read_records<R: BufRead>(
    mut reader: R, limit: usize, mut on_record: impl FnMut(Value),
) -> io::Result<()> {
    let mut line = Vec::new();
    let mut dropping = false;
    loop {
        let bytes = reader.fill_buf()?;
        if bytes.is_empty() {
            if !dropping && !line.is_empty() { parse(&line, &mut on_record); }
            return Ok(());
        }
        let newline = bytes.iter().position(|&b| b == b'\n');
        let end = newline.unwrap_or(bytes.len());
        if !dropping {
            if line.len().saturating_add(end) <= limit {
                line.extend_from_slice(&bytes[..end]);
            } else {
                line.clear();
                dropping = true;
            }
        }
        let used = end + if newline.is_some() { 1 } else { 0 };
        reader.consume(used);
        if newline.is_some() {
            if !dropping { parse(&line, &mut on_record); }
            line.clear();
            dropping = false;
        }
    }
}

fn parse(line: &[u8], on_record: &mut impl FnMut(Value)) {
    if let Ok(record) = serde_json::from_slice::<Value>(line) {
        if record.get("type").and_then(Value::as_str).is_some() { on_record(record); }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{BufReader, Cursor};
    fn request() -> Request {
        Request {chat_id:"chat-1".into(),prompt:"--yes --resume malicious".into(),profile:"general".into(),model:"qwen3:4b".into(),intelligent:true,quick:false,permission:PermissionMode::ReadOnly}
    }
    fn allowed(args: &[String]) -> &str {
        let index=args.iter().position(|arg|arg=="--allowed-tools").unwrap();
        &args[index+1]
    }
    #[test]
    fn arguments_are_read_only_and_prompt_is_not_a_flag() {
        let r = request();
        let args = r.args(Some("abc123ef"), true).unwrap();
        assert!(!args.contains(&"--yes".into()));
        assert!(!args.contains(&r.prompt));
        assert!(args.contains(&GENERAL_READ_TOOLS.into()));
        assert!(args.iter().any(|a|a.contains("Current permission: Read-only")));
        assert!(r.args(Some("../../secret"), true).is_err());
    }
    #[test]
    fn mode_allowlists_are_distinct_and_fail_closed() {
        let general=request();
        let general_args=general.args(None, true).unwrap();
        assert_eq!(allowed(&general_args),GENERAL_READ_TOOLS);
        assert!(!allowed(&general_args).contains("git_status"));
        assert!(!allowed(&general_args).contains("repo_map"));

        let mut coding=request(); coding.profile="code".into();
        let coding_args=coding.args(None, true).unwrap();
        assert_eq!(allowed(&coding_args),CODING_READ_TOOLS);
        for tool in ["git_status","git_diff","git_log","repo_map","graph_query"] {
            assert!(allowed(&coding_args).contains(tool), "{tool} should be available in Coding mode");
        }
        for blocked in ["git_commit","git_branch","git_push","run_command","diagnostics","lsp","lsp_rename"] {
            assert!(!allowed(&coding_args).contains(blocked), "{blocked} must stay unavailable");
        }
    }
    #[test]
    fn review_and_auto_permissions_have_separate_tool_capabilities() {
        let mut general=request(); general.permission=PermissionMode::Edit;
        let review=general.args(None, true).unwrap();
        assert_eq!(allowed(&review),GENERAL_REVIEW_TOOLS);
        assert!(allowed(&review).contains("web_fetch"));
        assert!(review.iter().any(|a|a=="review"));
        assert!(review.iter().any(|a|a.contains("Each file create/edit and each public web fetch requires a separate user approval")));

        general.permission=PermissionMode::Auto;
        let auto=general.args(None, true).unwrap();
        assert_eq!(allowed(&auto),GENERAL_AUTO_TOOLS);
        assert!(!allowed(&auto).contains("web_fetch"));
        assert!(allowed(&auto).contains("create_file"));

        let mut coding=request(); coding.profile="code".into(); coding.permission=PermissionMode::Edit;
        let coding_review=coding.args(None, true).unwrap();
        assert_eq!(allowed(&coding_review),CODING_REVIEW_TOOLS);
        assert!(allowed(&coding_review).contains("repo_map"));
        assert!(allowed(&coding_review).contains("web_fetch"));
    }
    #[test]
    fn quick_chat_never_offers_workspace_tools() {
        let mut r=request(); r.quick=true;
        let args=r.args(None, true).unwrap();
        assert_eq!(allowed(&args),"");
        assert_eq!(args[args.iter().position(|a|a=="--max-turns").unwrap()+1],"1");
        assert!(!args.contains(&"--approval-stream".into()));
    }

    #[test]
    fn permission_defaults_and_unknown_modes_fail_closed() {
        let mut payload=serde_json::json!({"chatId":"chat-1","prompt":"test","profile":"general","model":"","intelligent":false});
        let r:Request=serde_json::from_value(payload.clone()).unwrap();
        assert!(!r.interactive_approval(true));
        payload["permission"]=serde_json::json!("unrestricted");
        assert!(serde_json::from_value::<Request>(payload).is_err());
    }

    #[test]
    fn standalone_general_has_no_local_tools_and_only_approved_public_fetch() {
        let mut general=request();
        assert!(general.validate_workspace(false).is_ok());

        let read_only=general.args(None,false).unwrap();
        assert_eq!(allowed(&read_only),"");
        assert!(!read_only.iter().any(|a|a=="--approval-stream"));

        general.permission=PermissionMode::Edit;
        let review=general.args(None,false).unwrap();
        assert_eq!(allowed(&review),"web_fetch");
        assert!(general.interactive_approval(false));
        assert!(review.iter().any(|a|a=="review"));

        general.permission=PermissionMode::Auto;
        let auto=general.args(None,false).unwrap();
        assert_eq!(allowed(&auto),"");
        assert!(!general.interactive_approval(false));

        let mut coding=request();
        coding.profile="code".into();
        assert!(coding.validate_workspace(false).is_err());
        assert!(coding.args(None,false).is_err());
    }

    #[test]
    fn rejects_arbitrary_model_and_profile() {
        let mut r = request();
        r.model = "--yes".into(); assert!(r.args(None, true).is_err());
        r.model = "".into(); r.profile = "shell".into(); assert!(r.args(None, true).is_err());
    }
    #[test]
    fn records_handle_fragmentation_oversize_and_bad_json() {
        let content = format!("{{\"type\":\"delta\",\"text\":\"é\"}}\n{}\ninvalid\n{{\"type\":\"result\"}}", "x".repeat(120));
        let mut result = vec![];
        read_records(BufReader::with_capacity(3,Cursor::new(content)),64,|v| result.push(v)).unwrap();
        assert_eq!(result.len(),2);
        assert_eq!(result[0]["text"],"é");
        assert_eq!(result[1]["type"],"result");
    }
}
