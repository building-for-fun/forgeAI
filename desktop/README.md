# Forge Desktop — development preview

Forge Desktop is a separate Tauri 2 app using the system webview, a small Rust
process bridge, and the existing Forge headless CLI. No Electron, browser
extension, local HTTP server, or second agent. The CLI npm distribution and
current package version remain unchanged.

## Run from source

Install Node 22+, Rust (the stable toolchain), and the platform dependencies
from [Tauri's prerequisites](https://v2.tauri.app/start/prerequisites/).

- **macOS (Intel and Apple Silicon):** Xcode Command Line Tools (xcode-select --install).
- **Windows:** Visual Studio C++ Build Tools (Desktop development with C++)
  and Microsoft Edge WebView2. Use the MSVC Rust toolchain.
- **Linux:** WebKitGTK 4.1 and native build dependencies for your distribution,
  as listed in the Tauri prerequisites.

From the Forge repository root:

```sh
npm ci
cd desktop
npm install
npm run doctor  # optional; also runs automatically before dev
npm run dev
```

If Cargo is missing, install stable Rust from https://rustup.rs/ and reopen the terminal. On macOS/Linux, if Rust is installed but not on PATH, try `source ~/.cargo/env`. The doctor checks Node, dependencies, Cargo, rustc and macOS command line tools; it does not install anything or verify every native system library. Rust and native compilers are development-only requirements, not a requirement for the eventual installed app.

Run from a terminal with your existing Forge configuration and Node on PATH.
The app uses the Node executable provided by npm when available. It launches
the existing Forge source checkout; this is **not yet a standalone installer**.
The desktop manifest is separate, and npm/Cargo lockfiles should be generated
and committed after the first successful dependency resolution on a native
development machine. No runtime dependencies were added to the CLI package.

Choose a workspace, select General or Coding from the **Mode** selector,
select an installed model from the dropdown (refresh after installing one),
and ask a question. You can switch modes between turns without starting a new
conversation; the same saved session history is resumed with the newly selected
profile. Assistant messages are labeled with the mode used for that turn. Leave the model blank to use Forge's configured
default. Discovery uses the configured model server and lists explicitly configured hosted models without querying additional hosted providers. Model names are not proof of chat capabilities (embedding-only models may appear). If discovery fails, the configured default remains usable. Chat only omits all agent tools for that turn, caps it at one model iteration, and disables the experimental context policies. Its explicit empty tool allowlist now takes the direct-answer route instead of the agent's end-of-task summary. Workspace and prior session context, plus existing runtime startup behaviour, still apply. Use it for self-contained questions, not fresh repository analysis. Total elapsed, current model call time and first chunk time appear during streaming. The Context intelligence checkbox controls the four opt-in agent
flags for that turn. No model download, endpoint override or account is
performed by the desktop app. If Forge is configured with a hosted provider,
the existing provider will still be used.

Responses support a deliberately limited Markdown subset: headings, flat lists,
tables, quotes, emphasis, inline code and fenced code blocks (including partial
streaming fences). Common code languages have lightweight lexical coloring.
Copy buttons use the system webview clipboard when available; if unavailable,
select and copy manually. Raw HTML, hyperlinks and image syntax stay inert;
no remote resources are loaded. Full Markdown nesting and link navigation are
not yet supported.

The right-hand inspector presents actual streamed route, context character
budget, selected source ranges, tool status, model calls, token usage and
citation/checklist reports. References are checked structurally; they are
not a guarantee that every factual claim is correct. Explicit concise comparison tables with source references retain the requested format; the bullet-only audit is not applied to that format yet.

## Permissions

After selecting a folder, the workspace sidebar shows the resolved Forge project root and its shared CLI trust state. Use **Trust workspace** and confirm the displayed root to enable trusted project behavior, or **Revoke trust** to remove trust and saved permission grants. This is the existing trust store, not a separate desktop database. For a Git subfolder the scope is the repository root, not only that subfolder. Trust enables existing project instructions, hooks and settings; only trust repositories you know. Auto is disabled in the UI until trust has been confirmed; the runtime independently checks trust at authorization time. Edit · ask does not require trust. The inspector records all tools offered across the turn; an answer that refuses without a tool call is not an approval denial.

The selected mode applies on the next turn in the same conversation. The runtime records the previous mode and offers the current tool list to the model; identical stale read-only refusals are omitted from model context only, not the saved chat. A contradictory tool-free refusal on a clear edit request may be retried once. The inspector shows the runtime permission independently of the selected composer mode.

Edit · ask uses a separate native review for every proposed write, even after an earlier approval. For an actual edit request, Forge should submit the proposed change to the approval dialog, not ask you to type yes in chat. A draft-only request can still be answered without requesting a write.

Each new conversation defaults to **Read-only**. The composer offers **Edit · ask** (review each proposed create/edit/multi-edit with Approve or Reject) and **Auto · file edits** (explicit opt-in, automatically applies only ordinary file writes in an already-trusted project). Auto falls back to review in an untrusted project and prompts for explicit ask rules. Deny rules always win; review mode does not inherit allow rules, persistent grants, or yolo. Chat only disables all tools irrespective of the selected permission. A mode cannot be changed mid-turn. Approvals expire after five minutes; a stale, malformed or missing response is rejected. Stop cancels the running process; already completed changes are not rolled back.

No shell, Git write, web, or arbitrary MCP tools are exposed by these modes; automatic post-edit code verification is disabled in Desktop for now. Configured hooks and MCP startup still follow the existing runtime configuration, and this is not an OS sandbox. Use a trusted disposable checkout for testing; inspect the diff yourself before selecting Auto. The preview uses an internal framed stdin approval protocol with the shared CLI registry, not `--yes`.

## Boundaries

- Native folder picker; one active turn. No raw command, arbitrary executable,
  workspace path or session ID is accepted from the renderer.
- Read-only offers read_file, list_files, glob_files and search_files. Edit and Auto add only create_file, edit_file and multi_edit_file. No shell or Git write tools are exposed. Forge's
  existing configuration, trust, hooks, MCP startup, permissions and provider
  behavior still apply. **This is not an OS-level read-only sandbox.**
  Choose trusted workspaces and review any existing hooks or MCP settings.
- Prompt enters the CLI via stdin, not flags. UI renders model output through fixed DOM elements and text nodes, never
  parses model-provided HTML. The local webview uses a narrow IPC surface and no shell/fs permissions.
- Chats are in-window, with session resume delegated to Forge for the same
  workspace/profile. History browsing across app restarts comes later; Forge's
  normal session persistence remains in effect. Switching folders resets the
  visible conversations; it does not delete saved Forge sessions.
- Stop terminates the active process tree on Unix and attempts tree termination
  on Windows. Interrupted turns may not be saved. No concurrent agents yet.
- This preview does not bundle a Node runtime, sign installers, handle updates
  or automatically start Ollama. Platform build/tests remain required.

## Checks

```sh
npm run check
cargo test --manifest-path src-tauri/Cargo.toml
npm run tauri -- build --no-bundle
```

The separate Forge Desktop CI workflow compiles and tests the native bridge on macOS, Windows and Linux for desktop changes; it does not run during CLI package releases. Maintainer confirmed macOS window launch; full live chat/cancellation/resume and Windows/Linux launches remain pending, as do resolved lockfiles.

See [desktop distribution roadmap](../docs/desktop-distribution.md) for
macOS, Windows, Linux and Homebrew release plans.
