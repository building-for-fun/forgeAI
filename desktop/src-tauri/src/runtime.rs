use serde::Deserialize;
use serde_json::Value;
use std::io::{self, BufRead};

pub const READ_TOOLS: &str = "read_file,list_files,glob_files,search_files";
pub const FILE_TOOLS: &str = "read_file,list_files,glob_files,search_files,create_file,edit_file,multi_edit_file";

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

    pub fn interactive_approval(&self) -> bool {
        !self.quick && self.permission != PermissionMode::ReadOnly
    }

    pub fn args(&self, session: Option<&str>) -> Result<Vec<String>, String> {
        self.validate()?;
        let mut args: Vec<String> = [
            "-p", "--output-format", "stream-json", "--trace-context",
            "--profile", &self.profile, "--allowed-tools", if self.quick { "" } else if self.interactive_approval() { FILE_TOOLS } else { READ_TOOLS }, "--max-turns", if self.quick { "1" } else { "8" },
        ].iter().map(|s| s.to_string()).collect();
        if self.interactive_approval() {
            args.extend(["--approval-stream".into(), (if self.permission==PermissionMode::Auto {"auto"} else {"review"}).into()]);
        }
        let permission_prompt=if self.quick {
            "Current turn: Chat only. Answer directly and concisely without tools. Do not claim to inspect files or current project state."
        } else if self.interactive_approval() {
            "Current turn: file editing is enabled. When the user explicitly asks to create a new file, call create_file with its relative path and complete content. For changes to existing files, inspect the file and use edit_file or multi_edit_file. The runtime handles approval and may reject the call. Do not refuse based on an earlier read-only turn; use the tools actually offered now, and never claim a file changed without a successful tool result. Shell and Git write tools are unavailable."
        } else {
            "Current turn: read-only. Use offered read tools for workspace questions. Do not claim to create or modify files; if the user requests edits explain that they can choose Edit mode."
        };
        args.extend(["--append-system-prompt".into(),permission_prompt.into()]);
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
    #[test]
    fn arguments_are_read_only_and_prompt_is_not_a_flag() {
        let r = request();
        let args = r.args(Some("abc123ef")).unwrap();
        assert!(!args.contains(&"--yes".into()));
        assert!(!args.contains(&r.prompt));
        assert!(args.contains(&READ_TOOLS.into()));
        assert!(args.iter().any(|a|a.contains("Current turn: read-only")));
        assert!(r.args(Some("../../secret")).is_err());
    }
    #[test]
    fn quick_chat_never_offers_workspace_tools() {
        let mut r=request(); r.quick=true;
        let args=r.args(None).unwrap();
        assert_eq!(args[args.iter().position(|a|a=="--allowed-tools").unwrap()+1],"");
        assert_eq!(args[args.iter().position(|a|a=="--max-turns").unwrap()+1],"1");
        assert!(!args.contains(&READ_TOOLS.into()));
    }
    #[test]
    fn edit_and_auto_modes_are_file_only() {
        let mut r=request();
        for (mode, expected) in [(PermissionMode::Edit,"review"),(PermissionMode::Auto,"auto")] {
            r.permission=mode;
            let args=r.args(None).unwrap();
            assert!(args.contains(&FILE_TOOLS.into()));
            assert!(args.iter().any(|a|a.contains("Current turn: file editing is enabled")&&a.contains("call create_file")));
            assert_eq!(args[args.iter().position(|a|a=="--approval-stream").unwrap()+1],expected);
            assert!(!args.contains(&"--yes".into()));
            assert!(!args.contains(&"--yolo".into()));
        }
        r.quick=true;
        let args=r.args(None).unwrap();
        assert!(!args.contains(&"--approval-stream".into()));
        assert!(!args.contains(&FILE_TOOLS.into()));
        assert!(args.iter().any(|a|a.contains("Current turn: Chat only")));
    }

    #[test]
    fn permission_defaults_and_unknown_modes_fail_closed() {
        let mut payload=serde_json::json!({"chatId":"chat-1","prompt":"test","profile":"general","model":"","intelligent":false});
        let r:Request=serde_json::from_value(payload.clone()).unwrap();
        assert!(!r.interactive_approval());
        payload["permission"]=serde_json::json!("unrestricted");
        assert!(serde_json::from_value::<Request>(payload).is_err());
    }

    #[test]
    fn rejects_arbitrary_model_and_profile() {
        let mut r = request();
        r.model = "--yes".into(); assert!(r.args(None).is_err());
        r.model = "".into(); r.profile = "shell".into(); assert!(r.args(None).is_err());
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
