#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod runtime;

use runtime::{Request, EXPERIMENTS, valid_session, read_records};
use serde_json::{json, Value};
use std::{
    collections::HashMap, io::{BufReader, Write}, path::PathBuf,
    process::{Child, ChildStdin, Command, Stdio},
    sync::{Arc, Mutex, atomic::{AtomicBool, Ordering}},
    thread,
};
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

#[derive(Clone)]
struct ChatSession { workspace: Option<PathBuf>, session: Option<String> }

struct Active {
    chat_id: String,
    stdin: Arc<Mutex<Option<ChildStdin>>>,
    approval_stream: bool,
    pending_approval: Option<String>,
    child: Arc<Mutex<Child>>,
    cancelled: Arc<AtomicBool>,
}
#[derive(Default)]
struct Data {
    workspace: Option<PathBuf>,
    choosing: bool,
    listing: bool,
    trust_scope: Option<(String,String)>,
    active: Option<Active>,
    chats: HashMap<String, ChatSession>,
}
#[derive(Clone, Default)]
struct Runtime(Arc<Mutex<Data>>);

fn trusted(window: &WebviewWindow) -> Result<(), String> {
    if window.label() == "main" { Ok(()) } else { Err("Untrusted window.".into()) }
}

#[tauri::command]
async fn choose_workspace(window: WebviewWindow, app: AppHandle, state: State<'_, Runtime>) -> Result<Option<String>, String> {
    trusted(&window)?;
    let state = state.inner().clone();
    {
        let mut data = state.0.lock().map_err(|_| "Runtime unavailable.")?;
        if data.active.is_some() || data.choosing || data.listing { return Err("Finish the current action first.".into()); }
        data.choosing = true;
    }
    let selection = tauri::async_runtime::spawn_blocking(move || {
        app.dialog().file().set_title("Choose a Forge workspace").blocking_pick_folder()
            .map(|p| p.into_path().map_err(|e| e.to_string()).and_then(|p| p.canonicalize().map_err(|e| e.to_string())))
            .transpose()
    }).await;
    let mut data = state.0.lock().map_err(|_| "Runtime unavailable.")?;
    data.choosing = false;
    let chosen = selection.map_err(|e| e.to_string())??;
    if let Some(path) = chosen {
        if !path.is_dir() { return Err("Select a directory.".into()); }
        let label = path.to_str().ok_or("Workspace path must be valid UTF-8.")?.to_owned();
        if data.workspace.as_ref() != Some(&path) { data.chats.clear(); data.trust_scope=None; }
        data.workspace = Some(path);
        return Ok(Some(label));
    }
    Ok(None)
}

fn emit(window: &WebviewWindow, chat: &str, record: Value) {
    let _ = window.emit("forge-event", json!({"chatId":chat,"record":record}));
}

// The preview is launched from a trusted source checkout. Packaged releases
// will resolve a bundled runtime instead of embedding a developer's path.
fn repo_root() -> Result<PathBuf, String> {
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../..");
    root.canonicalize().map_err(|_| "Forge checkout not found.".into())
}

// A fixed, read-only catalog command. No renderer-supplied endpoint, path,
// executable, arguments or credentials. Use the selected workspace's config.
#[tauri::command]
async fn list_models(window: WebviewWindow, state: State<'_, Runtime>) -> Result<Value, String> {
    trusted(&window)?;
    let runtime = state.inner().clone();
    let root = repo_root()?;
    let workspace = {
        let mut data = runtime.0.lock().map_err(|_| "Runtime unavailable.")?;
        if data.active.is_some() || data.choosing || data.listing {
            return Err("Forge is busy.".into());
        }
        let workspace = data.workspace.clone().ok_or("Choose a workspace first.")?;
        data.listing = true;
        workspace
    };
    let result = tauri::async_runtime::spawn_blocking(move || {
        let node = std::env::var_os("npm_node_execpath").unwrap_or_else(|| "node".into());
        let mut cmd = Command::new(node);
        cmd.arg(root.join("desktop/scripts/model-catalog.mjs"))
            .current_dir(workspace).stdin(Stdio::null()).stderr(Stdio::null());
        #[cfg(windows)] {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x08000000);
        }
        let output = cmd.output().map_err(|_| "Could not start model discovery.".to_string())?;
        if !output.status.success() || output.stdout.len() > 128 * 1024 {
            return Err("Model discovery failed or timed out.".into());
        }
        serde_json::from_slice::<Value>(&output.stdout).map_err(|_| "Invalid model catalog.".into())
    }).await;
    if let Ok(mut data) = runtime.0.lock() { data.listing = false; }
    result.map_err(|_| "Model discovery interrupted.".to_string())?
}

// Only the native-selected workspace is used. The renderer never supplies a
// filesystem path, trust file or command; the mutation is tied to a prior status.
async fn workspace_trust_operation(runtime: Runtime, change: Option<bool>) -> Result<Value,String> {
    let root=repo_root()?;
    let (workspace,scope)={
        let mut data=runtime.0.lock().map_err(|_| "Runtime unavailable.")?;
        if data.active.is_some()||data.choosing||data.listing {return Err("Forge is busy.".into());}
        let workspace=data.workspace.clone().ok_or("Choose a workspace first.")?;
        let scope=if change.is_some() {Some(data.trust_scope.clone().ok_or("Refresh workspace trust first.")?)} else {None};
        data.listing=true;
        (workspace,scope)
    };
    let result=tauri::async_runtime::spawn_blocking(move || -> Result<Value,String> {
        let node=std::env::var_os("npm_node_execpath").unwrap_or_else(||"node".into());
        let mut cmd=Command::new(node);
        cmd.arg(root.join("desktop/scripts/workspace-trust.mjs"))
            .current_dir(workspace).stdin(Stdio::null()).stderr(Stdio::null());
        if let (Some(value),Some((expected_root,expected_store)))=(change,scope) {
            cmd.arg(if value {"trust"} else {"untrust"}).arg(expected_root).arg(expected_store);
        } else { cmd.arg("status"); }
        #[cfg(windows)] { use std::os::windows::process::CommandExt; cmd.creation_flags(0x08000000); }
        let output=cmd.output().map_err(|_|"Could not start workspace trust check.".to_string())?;
        if !output.status.success()||output.stdout.len()>128*1024 {
            return Err("Workspace trust operation failed. Refresh status and retry.".into());
        }
        serde_json::from_slice::<Value>(&output.stdout).map_err(|_|"Invalid workspace trust status.".into())
    }).await;
    let mut data=runtime.0.lock().map_err(|_|"Runtime unavailable.")?;
    data.listing=false;
    data.trust_scope=None;
    let value=result.map_err(|_|"Trust operation interrupted.".to_string())??;
    let project=value["root"].as_str().filter(|s|!s.is_empty()&&s.len()<32768).ok_or("Invalid trust root.")?;
    let store=value["store"].as_str().filter(|s|!s.is_empty()&&s.len()<32768).ok_or("Invalid trust store.")?;
    let trusted=value["trusted"].as_bool().ok_or("Invalid trust status.")?;
    data.trust_scope=Some((project.to_owned(),store.to_owned()));
    Ok(json!({"root":project,"trusted":trusted}))
}

#[tauri::command]
async fn workspace_trust(window:WebviewWindow,state:State<'_,Runtime>)->Result<Value,String>{
    trusted(&window)?;
    workspace_trust_operation(state.inner().clone(),None).await
}

#[tauri::command]
async fn set_workspace_trust(window:WebviewWindow,state:State<'_,Runtime>,value:bool)->Result<Value,String>{
    trusted(&window)?;
    workspace_trust_operation(state.inner().clone(),Some(value)).await
}

#[tauri::command]
fn run_turn(window: WebviewWindow, app: AppHandle, state: State<'_, Runtime>, request: Request) -> Result<(), String> {
    trusted(&window)?;
    request.validate()?;
    let runtime = state.inner().clone();
    let mut data = runtime.0.lock().map_err(|_| "Runtime unavailable.")?;
    if data.active.is_some() || data.choosing || data.listing { return Err("Forge is busy.".into()); }
    let workspace = data.workspace.clone();
    request.validate_workspace(workspace.is_some())?;
    let has_workspace = workspace.is_some();
    let cwd = if let Some(path) = workspace.as_ref() {
        path.clone()
    } else {
        let scratch = app.path().app_cache_dir()
            .map_err(|_| "Forge cache directory is unavailable.")?
            .join("general")
            .join(&request.chat_id);
        std::fs::create_dir_all(&scratch)
            .map_err(|_| "Could not prepare a standalone General session.")?;
        scratch
    };
    let saved = data.chats.get(&request.chat_id).cloned();
    if let Some(ref saved) = saved {
        if saved.workspace != workspace {
            return Err("A conversation cannot be moved to a different workspace.".into());
        }
    } else if data.chats.len() >= 100 {
        return Err("Restart Forge Desktop to start more chats.".into());
    }
    let root = repo_root()?;
    let launcher = root.join("bin/forge.mjs");
    if !launcher.is_file() || !root.join("node_modules/tsx").is_dir() {
        return Err("Install Forge dependencies in the repository root with npm ci.".into());
    }
    let node = std::env::var_os("npm_node_execpath").unwrap_or_else(|| "node".into());
    let mut cmd = Command::new(node);
    let args = request.args(saved.as_ref().and_then(|s| s.session.as_deref()), has_workspace)?;
    cmd.arg(launcher).args(args).current_dir(&cwd)
        .stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null());
    // Coding verification can spawn test commands outside the model tool loop.
    // Keep desktop edit modes file-only; configured hooks/MCP still apply.
    cmd.env("FORGE_VERIFY", "0");
    for key in EXPERIMENTS { cmd.env(key, if request.intelligent && !request.quick {"1"} else {"0"}); }
    #[cfg(unix)] {
        use std::os::unix::process::CommandExt;
        cmd.process_group(0);
    }
    #[cfg(windows)] {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
    }
    let mut child = cmd.spawn().map_err(|e| format!("Could not start Forge (Node 22+ required): {e}"))?;
    let stdin = Arc::new(Mutex::new(child.stdin.take()));
    let approval_stream = request.interactive_approval(has_workspace);
    let stdout = child.stdout.take().expect("piped stdout");
    let child = Arc::new(Mutex::new(child));
    let cancelled = Arc::new(AtomicBool::new(false));
    data.active = Some(Active {chat_id:request.chat_id.clone(),stdin:stdin.clone(),approval_stream,pending_approval:None,child:child.clone(),cancelled:cancelled.clone()});
    data.chats.insert(request.chat_id.clone(),ChatSession {
        workspace,session:saved.and_then(|s|s.session),
    });
    drop(data);

    thread::spawn(move || {
        let chat = request.chat_id;
        let mut received_result = false;
        if let Ok(mut slot) = stdin.lock() {
            if let Some(pipe) = slot.as_mut() {
                if approval_stream {
                    let frame = json!({"type":"prompt","prompt":request.prompt});
                    if writeln!(pipe,"{}",frame).is_err() { slot.take(); }
                } else {
                    let _ = pipe.write_all(request.prompt.as_bytes());
                    slot.take();
                }
            }
        }
        let read = read_records(BufReader::new(stdout),2*1024*1024,|record| {
            if cancelled.load(Ordering::Acquire) { return; }
            if record["type"] == "approval.request" {
                let Ok(mut data) = runtime.0.lock() else { return; };
                let Some(run) = data.active.as_mut().filter(|r|r.chat_id==chat && r.approval_stream) else { return; };
                let id=record["requestId"].as_str().filter(|id|id.len()==36 && id.bytes().all(|b|b.is_ascii_hexdigit()||b==b'-'));
                let tool=record["tool"].as_str().unwrap_or("");
                let preview=record["preview"].as_str().filter(|p|!p.trim().is_empty() && p.len()<=128_000);
                if run.pending_approval.is_some() || id.is_none() || preview.is_none() || !matches!(tool,"create_file"|"edit_file"|"multi_edit_file"|"web_fetch") {
                    if let Ok(mut slot)=run.stdin.lock() { slot.take(); }
                    return;
                }
                run.pending_approval=id.map(str::to_owned);
            }
            if record["type"] == "approval.resolved" {
                if let Ok(mut data)=runtime.0.lock() {
                    if let Some(run)=data.active.as_mut().filter(|r|r.chat_id==chat) {
                        if run.pending_approval.as_deref()==record["requestId"].as_str() {
                            run.pending_approval=None;
                        }
                    }
                }
            }
            if record["type"] == "result" {
                received_result = true;
                if record["is_error"] == false {
                    if let Some(id) = record["session_id"].as_str().filter(|id|valid_session(id)) {
                        if let Ok(mut data) = runtime.0.lock() {
                            if let Some(saved) = data.chats.get_mut(&chat) { saved.session = Some(id.into()); }
                        }
                    }
                }
            }
            emit(&window,&chat,record);
        });
        if let Ok(mut slot)=stdin.lock() { slot.take(); }
        // try_wait rather than waiting with the lock; stop must still be able
        // to terminate the child if stdout closes before the process exits.
        let status = loop {
            let status = child.lock().ok().and_then(|mut c| c.try_wait().ok());
            match status {
                Some(Some(s)) => break s.code(),
                Some(None) => thread::sleep(std::time::Duration::from_millis(30)),
                None => break None,
            }
        };
        if let Ok(mut data) = runtime.0.lock() { data.active = None; }
        if read.is_err() && !cancelled.load(Ordering::Acquire) {
            emit(&window,&chat,json!({"type":"desktop.error","text":"Could not read runtime output."}));
        }
        emit(&window,&chat,json!({"type":"desktop.exit","code":status,
            "cancelled":cancelled.load(Ordering::Acquire),"receivedResult":received_result}));
    });
    Ok(())
}

#[tauri::command]
fn decide_approval(window: WebviewWindow,state:State<'_,Runtime>,chat_id:String,request_id:String,approved:bool) -> Result<(),String> {
    trusted(&window)?;
    let mut data=state.0.lock().map_err(|_| "Runtime unavailable.")?;
    let run=data.active.as_mut().filter(|r|r.chat_id==chat_id && r.approval_stream && !r.cancelled.load(Ordering::Acquire)).ok_or("No active approval.")?;
    if run.pending_approval.as_deref()!=Some(request_id.as_str()) { return Err("Approval is no longer pending.".into()); }
    let mut slot=run.stdin.lock().map_err(|_| "Approval channel unavailable.")?;
    let pipe=slot.as_mut().ok_or("Approval channel closed.")?;
    if writeln!(pipe,"{}",json!({"type":"approval.decision","requestId":request_id,"approved":approved})).is_err() {
        slot.take();
        run.pending_approval=None;
        return Err("Approval could not be delivered.".into());
    }
    run.pending_approval=None;
    Ok(())
}

fn stop(state: &Runtime) {
    let Ok(data) = state.0.lock() else { return; };
    let Some(run) = &data.active else { return; };
    if run.cancelled.swap(true,Ordering::AcqRel) { return; }
    let Ok(mut child) = run.child.lock() else { return; };
    #[cfg(unix)] {
        // Kill only the group created for this Forge subprocess, including its launcher child.
        // Interrupted turns may not be persisted.
        unsafe { libc::kill(-(child.id() as i32),libc::SIGKILL); }
    }
    #[cfg(windows)] {
        if matches!(child.try_wait(),Ok(Some(_))) { return; }
        use std::os::windows::process::CommandExt;
        // Use the OS's taskkill executable, not a shell or user-controlled command.
        if let Some(system) = std::env::var_os("SystemRoot") {
            let _ = Command::new(PathBuf::from(system).join("System32/taskkill.exe"))
                .args(["/PID",&child.id().to_string(),"/T","/F"])
                .creation_flags(0x08000000).stdout(Stdio::null()).stderr(Stdio::null()).status();
        }
    }
    let _ = child.kill();
}

#[tauri::command]
fn stop_turn(window: WebviewWindow,state:State<'_,Runtime>) -> Result<(),String> {
    trusted(&window)?;
    stop(state.inner());
    Ok(())
}

fn main() {
    tauri::Builder::default()
        .manage(Runtime::default())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![choose_workspace,list_models,workspace_trust,set_workspace_trust,run_turn,stop_turn,decide_approval])
        .on_window_event(|window,event| {
            if matches!(event,tauri::WindowEvent::CloseRequested {..}) {
                stop(window.state::<Runtime>().inner());
            }
        })
        .run(tauri::generate_context!())
        .expect("error starting Forge Desktop");
}
