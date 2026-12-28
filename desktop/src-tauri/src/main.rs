#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod runtime;

use runtime::{Request, EXPERIMENTS, valid_session, read_records};
use serde_json::{json, Value};
use std::{
    collections::HashMap, io::{BufReader, Write}, path::PathBuf,
    process::{Child, Command, Stdio},
    sync::{Arc, Mutex, atomic::{AtomicBool, Ordering}},
    thread,
};
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

#[derive(Clone)]
struct ChatSession { workspace: PathBuf, profile: String, session: Option<String> }

struct Active {
    child: Arc<Mutex<Child>>,
    cancelled: Arc<AtomicBool>,
}
#[derive(Default)]
struct Data {
    workspace: Option<PathBuf>,
    choosing: bool,
    listing: bool,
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
        if data.workspace.as_ref() != Some(&path) { data.chats.clear(); }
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

#[tauri::command]
fn run_turn(window: WebviewWindow, state: State<'_, Runtime>, request: Request) -> Result<(), String> {
    trusted(&window)?;
    request.validate()?;
    let runtime = state.inner().clone();
    let mut data = runtime.0.lock().map_err(|_| "Runtime unavailable.")?;
    if data.active.is_some() || data.choosing || data.listing { return Err("Forge is busy.".into()); }
    let workspace = data.workspace.clone().ok_or("Choose a workspace first.")?;
    let saved = data.chats.get(&request.chat_id).cloned();
    if let Some(ref saved) = saved {
        if saved.workspace != workspace || saved.profile != request.profile {
            return Err("Start a new chat for a different workspace or profile.".into());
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
    let args = request.args(saved.as_ref().and_then(|s| s.session.as_deref()))?;
    cmd.arg(launcher).args(args).current_dir(&workspace)
        .stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null());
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
    let stdin = child.stdin.take().expect("piped stdin");
    let stdout = child.stdout.take().expect("piped stdout");
    let child = Arc::new(Mutex::new(child));
    let cancelled = Arc::new(AtomicBool::new(false));
    data.active = Some(Active {child:child.clone(),cancelled:cancelled.clone()});
    data.chats.insert(request.chat_id.clone(),ChatSession {
        workspace,profile:request.profile,session:saved.and_then(|s|s.session),
    });
    drop(data);

    thread::spawn(move || {
        let chat = request.chat_id;
        let mut received_result = false;
        let mut stdin = stdin;
        let _ = stdin.write_all(request.prompt.as_bytes());
        drop(stdin);
        let read = read_records(BufReader::new(stdout),2*1024*1024,|record| {
            if cancelled.load(Ordering::Acquire) { return; }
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
        .invoke_handler(tauri::generate_handler![choose_workspace,list_models,run_turn,stop_turn])
        .on_window_event(|window,event| {
            if matches!(event,tauri::WindowEvent::CloseRequested {..}) {
                stop(window.state::<Runtime>().inner());
            }
        })
        .run(tauri::generate_context!())
        .expect("error starting Forge Desktop");
}
