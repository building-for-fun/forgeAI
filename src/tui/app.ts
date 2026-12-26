
import {
  BoxRenderable,
  TextareaRenderable,
  TextRenderable,
  createCliRenderer,
} from "@opentui/core";

import { createAgentSession } from "../agent";
import { mcpStatus, mcpToolNames, startMcp, stopMcp } from "../mcp/client";
import { listModels } from "../llm";
import {
  listAllModels,
  LOCAL_PROVIDER,
  providerOf,
  resolveModel,
  type ModelChoice,
} from "../providers";
import { buildTunedModel, parseNumCtx } from "../modelfile";
import {
  readClipboardImageDetailed,
  loadImageFile,
  resolveImageModel,
  resolveVisionModel,
  VISION_SETUP_HINT,
  type ImageInput,
} from "../images";
import { loadSettings, saveSettings } from "../settings";
import type { AgentEvent } from "../session/events";

import {
  listSessions,
  newSessionId,
  saveSession,
  type SavedSession,
} from "../session/store";
import { expandCommand, loadAgents, loadSkills } from "../extensions/registry";
import { changeLog } from "../session/changes";
import { checkpoints, type RewindScope } from "../session/checkpoints";
import { projectTrust, resolveProjectRoot } from "../permissions/trust";
import { checkCall, describeRules } from "../permissions/rules-cli";
import { formatDoctor, runDoctor } from "../doctor";
import { formatAudit, readAudit } from "../security/audit-view";
import type { TodoItem } from "../tools/todo/store";
import {
  ConversationView,
  type StreamingMessage,
  type ToolRow,
} from "./conversation";
import { findCommands, SLASH_COMMANDS } from "./commands";
import {
  activeMention,
  completeMention,
  expandMentions,
  findFiles,
  listProjectFiles,
  recentFiles,
} from "./files";
import { copyNative, lastCodeBlock } from "./clipboard";
import { buildInitPrompt } from "../init";
import { loadInstructions } from "../instructions";
import { PromptHistory } from "./history";
import {
  contextColor,
  contextPercent,
  renderContextMeter,
  formatTokens,
} from "./context-meter";

import { AGENT_TOOLS } from "../agent-tools";
import { runUserShell, shellContext } from "../shell-passthrough";
import { toolRegistry } from "../tools";
import { sandboxStatus } from "../security/sandbox";
import { formatLocation, formatSafety, gitInfo, shortPath } from "./status";
import { TuiApproval } from "./approval";
import { checkEnvironment } from "../setup";
import { THEMES, theme, themeName } from "./theme";

const MODE_STYLE = {
  plan: { label: "PLAN", detail: "read-only", color: "#7aa2f7" },
  build: {
    label: "BUILD",
    detail: "writes need approval",
    color: theme.accent,
  },
} as const;

export async function startTUI(): Promise<void> {
  const renderer = await createCliRenderer({
    exitOnCtrlC: false,
    backgroundColor: theme.background,
    consoleMode: "console-overlay",
    onDestroy: () => void stopMcp(),
  });

  await startMcp();

  let busy = false;
  let selectedIndex = 0;
  let menuDismissed = false;

  type MenuItem = {
    label: string;
    description: string;
    value: string;
  };

  let menuMode: "command" | "file" = "command";
  let modelChoices: ModelChoice[] = [];

  async function refreshModelChoices(): Promise<ModelChoice[]> {
    modelChoices = await listAllModels();
    return modelChoices;
  }
  let items: MenuItem[] = [];

  const MENU_ROWS = 8;
  const history = new PromptHistory();
  let projectFiles: string[] = [];
  let fileSet = new Set<string>();
  let recentList: string[] = [];
  // Output of `!cmd` runs, shown to the model with the next prompt.
  const shellContexts: string[] = [];
  let abortController: AbortController | null = null;
  let lastCtrlC = 0;
  let lastResponse = "";

  const IDLE_HINT =
    "Ready  ·  / commands  ·  @ files  ·  ! shell  ·  ⇧Tab plan/build  ·  ↑↓ history";

  async function refreshFiles(): Promise<void> {
    try {
      projectFiles = await listProjectFiles();
      fileSet = new Set(projectFiles);
      recentList = await recentFiles();
    } catch {
      // File tagging is optional; keep the previous list.
    }
  }

  void refreshFiles();

  void checkEnvironment().then((report) => {
    if (!report.ok) {
      conversation.addNotice("SETUP NEEDED\n" + report.lines.join("\n"));
    }
  });

  // Track running tool rows so their status can
  // be updated when the matching event arrives.
  const runningTools = new Map<string, ToolRow[]>();

  // ----------------------------------------------
  // Root
  // ----------------------------------------------

  const root = new BoxRenderable(renderer, {
    id: "forge-root",
    width: "100%",
    height: "100%",
    flexDirection: "column",
    backgroundColor: theme.background,
    padding: 1,
    gap: 1,
  });

  // ----------------------------------------------
  // Welcome/header
  // ----------------------------------------------

  const header = new BoxRenderable(renderer, {
    id: "forge-header",
    width: "100%",
    flexDirection: "column",
    alignItems: "center",
    padding: 1,
    gap: 1,
    flexShrink: 0,
  });

  header.add(
    new TextRenderable(renderer, {
      content: "◆ FORGE",
      fg: theme.highlight,
    })
  );

  header.add(
    new TextRenderable(renderer, {
      content: "Local intelligence. Developer control.",
      fg: theme.muted,
    })
  );

  // ----------------------------------------------
  // Conversation
  // ----------------------------------------------

  const trust = projectTrust();
  let sessionId = newSessionId();
  let sessionTitle = "";
  const conversation = new ConversationView(renderer);
  let streaming: StreamingMessage | null = null;
  let streamedText = "";
  let streamedFinal: string | null = null;

  // ----------------------------------------------
  // Command picker
  // ----------------------------------------------

  const menu = new BoxRenderable(renderer, {
    id: "forge-command-menu",
    width: "100%",
    flexDirection: "column",
    backgroundColor: theme.menu,
    padding: 1,
    gap: 0,
    flexShrink: 0,
  });

  menu.visible = false;

  const menuRows = Array.from({ length: MENU_ROWS }, (_, index) => {
    const row = new BoxRenderable(renderer, {
      id: `forge-command-row-${index}`,
      width: "100%",
      height: 1,
      flexDirection: "row",
      backgroundColor: theme.menu,
      paddingX: 1,
      gap: 2,
    });

    const name = new TextRenderable(renderer, {
      content: "",
      flexShrink: 0,
      fg: theme.highlight,
    });

    const description = new TextRenderable(renderer, {
      content: "",
      flexGrow: 1,
      fg: theme.muted,
      truncate: true,
    });

    row.add(name);
    row.add(description);
    menu.add(row);

    return { row, name, description };
  });

  // ----------------------------------------------
  // Composer
  // ----------------------------------------------

  const composer = new BoxRenderable(renderer, {
    id: "forge-composer",
    width: "100%",
    flexDirection: "row",
    backgroundColor: theme.panel,
    flexShrink: 0,
  });

  const composerAccent = new BoxRenderable(renderer, {
    width: 1,
    backgroundColor: theme.accent,
    alignSelf: "stretch",
  });

  const composerContent = new BoxRenderable(renderer, {
    flexGrow: 1,
    flexBasis: 0,
    flexDirection: "column",
    padding: 1,
    gap: 1,
  });

  // Multi-line editor: Enter submits; Shift+Enter or Ctrl+J inserts a
  // newline. It grows with its content up to MAX_INPUT_ROWS.
  const MAX_INPUT_ROWS = 8;

  const input = new TextareaRenderable(renderer, {
    id: "forge-input",
    width: "100%",
    minHeight: 1,
    maxHeight: MAX_INPUT_ROWS,
    wrapMode: "word",
    keyBindings: [
      { name: "return", action: "submit" },
      { name: "kpenter", action: "submit" },
      { name: "return", shift: true, action: "newline" },
      { name: "return", meta: true, action: "newline" },
      { name: "j", ctrl: true, action: "newline" },
      { name: "linefeed", action: "newline" },
    ],
    placeholder: "Ask Forge anything...",
    backgroundColor: theme.panel,
    focusedBackgroundColor: theme.panel,
    textColor: theme.foreground,
    cursorColor: theme.accent,
  });

  const modelInfo = new TextRenderable(renderer, {
    content: "",
    fg: theme.accent,
  });

  composerContent.add(input);
  composerContent.add(modelInfo);

  composer.add(composerAccent);
  composer.add(composerContent);
  const approval = new TuiApproval(renderer, input);
  toolRegistry.setApprovalHandler(approval.approve);

  // ----------------------------------------------
  // Activity and footer
  // ----------------------------------------------

  const activity = new TextRenderable(renderer, {
    content: IDLE_HINT,
    fg: theme.muted,
    flexShrink: 0,
  });

  const todoPanel = new TextRenderable(renderer, {
    content: "",
    fg: theme.foreground,
    flexShrink: 0,
    visible: false,
  });

  function renderTodos(items: readonly TodoItem[]): void {
    todoPanel.visible = items.length > 0;
    todoPanel.content = items
      .map((t) => {
        const mark =
          t.status === "done" ? "☒" : t.status === "in_progress" ? "▶" : "☐";
        return ` ${mark} ${t.text}`;
      })
      .join("\n");
  }

  const footer = new BoxRenderable(renderer, {
    id: "forge-footer",
    width: "100%",
    flexDirection: "row",
    justifyContent: "space-between",
    flexShrink: 0,
  });

  const location = new TextRenderable(renderer, {
    content: shortPath(process.cwd()),
    fg: theme.muted,
  });

  footer.add(location);

  const contextMeter = new TextRenderable(renderer, {
    content: "",
    fg: theme.muted,
  });

  footer.add(contextMeter);

  const safetyBadge = new TextRenderable(renderer, {
    content: "",
    fg: theme.muted,
  });

  footer.add(safetyBadge);

  // The version is the first thing dropped on narrow terminals.
  if (renderer.width >= 100) {
    footer.add(
      new TextRenderable(renderer, {
        content: "Forge v0.1.0",
        fg: theme.muted,
      })
    );
  }

  // ----------------------------------------------
  // Assemble
  // ----------------------------------------------

  root.add(header);
  root.add(conversation.scroll);
  root.add(todoPanel);
  root.add(approval.panel);
  root.add(menu);
  root.add(composer);
  root.add(activity);
  root.add(footer);

  renderer.root.add(root);

  // ----------------------------------------------
  // Command picker behavior
  // ----------------------------------------------

  let sandboxOn: boolean | undefined;

  function updateSafetyBadge(): void {
    // The sandbox probe runs a process once, so it is done lazily.
    sandboxOn ??= !/^(off|unavailable)/.test(sandboxStatus());

    safetyBadge.content = formatSafety({
      trusted: trust.isTrusted(),
      yolo: toolRegistry.isYolo(),
      sandbox: sandboxOn,
    });
    safetyBadge.fg =
      toolRegistry.isYolo() || !trust.isTrusted() ? theme.warning : theme.muted;
  }

  async function updateStatus(): Promise<void> {
    updateSafetyBadge();
    location.content = formatLocation(process.cwd(), await gitInfo(process.cwd()));
  }

  function updateContextMeter(): void {
    const stats = session.getStats();

    const usage = session.getUsage();

    contextMeter.content =
      renderContextMeter(stats) +
      (usage.promptTokens + usage.completionTokens > 0
        ? `  ·  ${formatTokens(usage.promptTokens + usage.completionTokens)} tok used`
        : "");
    contextMeter.fg = contextColor(contextPercent(stats), {
      ok: theme.selected,
      warn: theme.warning,
      danger: theme.error,
    });
  }

  function hideMenu(): void {
    menu.visible = false;
  }

  function computeItems(value: string): MenuItem[] {
    if (busy || menuDismissed) {
      return [];
    }

    // `/model <query>` doubles as a model picker.
    const pick = /^\/model(?:\s+(plan|build))?\s+(\S*)$/.exec(value);

    if (pick) {
      menuMode = "command";
      const slot = pick[1] ? `${pick[1]} ` : "";
      const query = pick[2].toLowerCase();

      return modelChoices
        .filter((m) => m.ref.toLowerCase().includes(query))
        .map((m) => ({
          label: m.ref,
          description: m.provider,
          value: `/model ${slot}${m.ref}`,
        }));
    }

    if (value.startsWith("/")) {
      menuMode = "command";

      return findCommands(value).map((command) => ({
        label: command.name,
        description: command.description,
        value: command.name,
      }));
    }

    const mention = activeMention(value);

    if (mention) {
      menuMode = "file";

      return findFiles(mention.query, projectFiles, MENU_ROWS, recentList).map(
        (path) => ({
          label: path,
          description: "",
          value: path,
        })
      );
    }

    return [];
  }

  function updateMenu(value: string): void {
    items = computeItems(value).slice(0, MENU_ROWS);

    const show = items.length > 0;

    menu.visible = show;

    if (selectedIndex < 0 || selectedIndex >= items.length) {
      selectedIndex = 0;
    }

    menuRows.forEach((entry, index) => {
      const item = items[index];

      entry.row.visible = Boolean(item);

      if (!item) {
        return;
      }

      const active = index === selectedIndex;

      entry.row.backgroundColor = active
        ? theme.selected
        : theme.menu;

      entry.name.content = item.label;
      entry.description.content = item.description;

      entry.name.fg = active
        ? theme.selectedText
        : theme.highlight;

      entry.description.fg = active
        ? theme.selectedText
        : theme.muted;
    });

    if (show) {
      activity.content =
        menuMode === "file"
          ? "↑↓ Navigate · Tab/Enter Attach file · Esc Close"
          : "↑↓ Navigate · Tab Complete · Enter Run · Esc Close";
    } else if (!busy) {
      activity.content = IDLE_HINT;
    }
  }

  function moveSelection(direction: number): void {
    if (items.length === 0) {
      return;
    }

    selectedIndex =
      (selectedIndex + direction + items.length) %
      items.length;

    updateMenu(input.plainText);
  }

  function updateModeUI(): void {
    const style = MODE_STYLE[session.getMode()];

    composerAccent.backgroundColor = style.color;
    modelInfo.fg = style.color;
    modelInfo.content =
      `${style.label} · ${style.detail} · ${session.getModel()} · ${providerOf(session.getModel())}`;
  }

  function switchMode(mode: "plan" | "build"): void {
    if (session.getMode() === mode) {
      return;
    }

    session.setMode(mode);
    updateModeUI();

    conversation.addNotice(
      mode === "plan"
        ? "PLAN mode: Forge will investigate and write a plan. " +
            "Nothing is modified. Use /build or Shift+Tab to implement."
        : "BUILD mode: Forge can edit files and run commands " +
            "(writes need approval)."
    );
  }

  function writeInput(value: string): void {
    input.setText(value);
    input.gotoBufferEnd();
  }

  function setInput(value: string): void {
    writeInput(value);
    updateMenu(value);
  }

  async function copyText(text: string): Promise<boolean> {
    return (
      (await copyNative(text)) ||
      renderer.copyToClipboardOSC52(text)
    );
  }

  async function copyCommand(arg: string): Promise<void> {
    const wantsCode = arg === "code";

    if (!lastResponse) {
      conversation.addNotice("Nothing to copy yet.");
      return;
    }

    const text = wantsCode
      ? lastCodeBlock(lastResponse)
      : lastResponse;

    if (text === null) {
      conversation.addNotice(
        "No code block in the last response."
      );
      return;
    }

    const copied = await copyText(text);

    conversation.addNotice(
      copied
        ? `Copied ${wantsCode ? "code block" : "last response"} ` +
            `(${text.length} chars) to clipboard.`
        : "Could not access the clipboard."
    );
  }

  // Keep keyboard focus in the composer after any click or selection.
  const keepInputFocused = (): void => {
    if (!input.focused) {
      input.focus();
    }
  };

  renderer.root.onMouseDown = keepInputFocused;
  renderer.root.onMouseUp = keepInputFocused;

  // Copy on mouse release, like Copilot CLI.
  renderer.on("selection", (selection) => {
    keepInputFocused();

    const text = selection?.getSelectedText() ?? "";

    if (!text.trim()) {
      return;
    }

    void copyText(text).then((copied) => {
      activity.content = copied
        ? `Copied ${text.length} chars to clipboard`
        : "Could not access the clipboard";
    });
  });

  function persistSession(): void {
    const turns = session.exportTurns();

    if (turns.length === 0) {
      return;
    }

    try {
      saveSession({
        id: sessionId,
        root: trust.root,
        title: sessionTitle || userText(turns[0]) || "(untitled)",
        updatedAt: new Date().toISOString(),
        profile: session.getProfile(),
        mode: session.getMode(),
        plan: session.getPlan(),
        turns,
      });
    } catch {
      // Persistence is best effort; never break the session.
    }
  }

  function userText(turn: readonly { role: string; content?: unknown }[]): string {
    const first = turn.find((m) => m.role === "user");
    const text = typeof first?.content === "string" ? first.content : "";
    return text.replace(/\s+/g, " ").trim().slice(0, 70);
  }

  function describe(s: SavedSession): string {
    return `${s.updatedAt.slice(0, 16).replace("T", " ")}  ` +
      `${s.turns.length} turn(s)  ${s.title}`;
  }

  function resumeSession(saved: SavedSession): void {
    session.loadState(saved.turns, saved.plan);
    sessionId = saved.id;
    sessionTitle = saved.title;
    lastResponse = "";
    checkpoints.clear();
    renderTurns(saved.turns);

    conversation.addNotice(
      `Resumed session "${saved.title}" (${saved.turns.length} turn(s)).`
    );
    updateContextMeter();
    activity.content = "Session resumed";
  }

  function renderTurns(turns: readonly (readonly { role: string; content?: unknown }[])[]): void {
    lastResponse = "";
    conversation.clear();
    runningTools.clear();
    header.visible = turns.length === 0;

    for (const turn of turns) {
      const user = turn.find((m) => m.role === "user");
      const answer = [...turn]
        .reverse()
        .find((m) => m.role === "assistant" && m.content);

      if (typeof user?.content === "string") {
        conversation.addUser(user.content.slice(0, 300));
      }
      if (typeof answer?.content === "string") {
        conversation.addAssistant(answer.content);
        lastResponse = answer.content;
      }
    }
  }

  function rewindCommand(args: string[]): void {
    const items = checkpoints.list();

    if (busy) {
      conversation.addNotice("Wait for the current task to finish.");
      return;
    }

    if (args.length === 0) {
      conversation.addNotice(
        items.length === 0
          ? "No checkpoints yet. Send a prompt first."
          : "CHECKPOINTS (state before each prompt)\n\n" +
              items
                .map((c, i) => {
                  const files = checkpoints.filesSince(i + 1, changeLog).length;
                  return `${String(i + 1).padStart(2)}. ${c.prompt}${files ? `   [${files} file(s) changed since]` : ""}`;
                })
                .join("\n") +
              "\n\nRewind: /rewind <n> [code|chat|both]   (default both)\n" +
              "code = restore files, chat = forget the conversation after that prompt.\n" +
              "Files changed by run_command are not tracked; use git for those."
      );
      return;
    }

    const n = Number(args[0]);
    const scope = (args[1] ?? "both") as RewindScope;
    const cp = checkpoints.get(n);

    if (!Number.isInteger(n) || !cp) {
      conversation.addNotice(`No checkpoint ${args[0]}. Use /rewind to list them.`);
      return;
    }

    if (!["code", "chat", "both"].includes(scope)) {
      conversation.addNotice("Scope must be code, chat or both.");
      return;
    }

    const notes: string[] = [];

    if (scope !== "chat") notes.push(changeLog.undoTo(cp.mark));
    void updateStatus();

    if (scope !== "code") {
      if (cp.turnIndex === null) {
        notes.push("Conversation cannot be rewound past a /compact; use /rewind " + n + " code.");
      } else {
        session.truncateTurns(cp.turnIndex);
        renderTurns(session.exportTurns());
        checkpoints.dropFrom(n);
        persistSession();
        updateContextMeter();
        notes.push(`Conversation rewound to before: "${cp.prompt}"`);
      }
    }

    conversation.addNotice(`Rewound to checkpoint ${n}.\n${notes.join("\n")}`);
  }

  function clearConversation(): void {
    sessionId = newSessionId();
    sessionTitle = "";
    session.clear();
    checkpoints.clear();
    lastResponse = "";
    conversation.clear();
    runningTools.clear();

    header.visible = true;
    updateContextMeter();
    activity.content = "Conversation cleared";
    resetComposer();
  }

  function interrupt(): void {
    abortController?.abort();
    approval.cancel();
    activity.content = "Interrupting...";
  }

  function resetComposer(): void {
    menuDismissed = false;
    selectedIndex = 0;
    hideMenu();
    writeInput("");
    input.focus();
  }

  // ----------------------------------------------
  // Agent event handling
  // ----------------------------------------------

  function handleAgentEvent(event: AgentEvent): void {
    switch (event.type) {
      case "iteration.started": {
        activity.content =
          `Thinking · step ${event.iteration}/` +
          `${event.maxIterations}`;
        updateContextMeter();
        break;
      }

      case "tool.started": {
        activity.content = `Running ${event.name}...`;

        const row = conversation.addTool(event.name);
        const queue = runningTools.get(event.name) ?? [];

        queue.push(row);
        runningTools.set(event.name, queue);
        break;
      }

      case "tool.completed": {
        const queue = runningTools.get(event.name);
        const row = queue?.shift();

        row?.update(event.status);

        if (queue?.length === 0) {
          runningTools.delete(event.name);
        }

        activity.content =
          `${event.name} · ${event.status}`;
        break;
      }

      case "notice": {
        conversation.addNotice(event.text);
        break;
      }

      case "todos.updated": {
        renderTodos(event.todos);
        break;
      }

      case "message.delta": {
        streaming ??= conversation.streamAssistant();
        streamedText += event.text;
        streaming.append(event.text);
        break;
      }

      case "message.end": {
        if (streaming) {
          if (streamedText.trim()) {
            streaming.finish();
            streamedFinal = streamedText.trim();
          } else {
            streaming.remove();
          }
        }
        streaming = null;
        streamedText = "";
        break;
      }

      case "turn.completed": {
        lastResponse = event.content;
        if (streamedFinal !== event.content) {
          conversation.addAssistant(event.content);
        }
        streamedFinal = null;
        persistSession();

        if (session.getMode() === "plan" && session.getPlan()) {
          conversation.addNotice(
            "Plan ready. Press Shift+Tab or type /build to " +
              "implement it, or keep refining it here."
          );
        }
        updateContextMeter();
        void updateStatus();
        void refreshFiles();
        activity.content = "Ready";
        break;
      }
    }
  }

  // ----------------------------------------------
  // Agent session
  // ----------------------------------------------

  const session = createAgentSession({
    onEvent: handleAgentEvent,
    allowedTools: [...AGENT_TOOLS, ...mcpToolNames()],
  });

  if (session.getProfile() !== "code") {
    conversation.addNotice(`Profile: ${session.getProfile()}`);
  }

  void refreshModelChoices();

  // ----------------------------------------------
  // Handle submitted commands and prompts
  // ----------------------------------------------

  // `display` is what the chat shows when the prompt sent to the
  // model is long or generated (for example /init).
  async function askTrust(): Promise<void> {
    if (trust.isTrusted()) {
      conversation.addNotice("This project is already trusted.");
      return;
    }

    const decision = await approval.approve({
      tool: "trust",
      heading: "Do you trust this project?",
      preview:
        `${trust.root}\n\n` +
        "Forge can read files, edit code and run commands here.\n\n" +
        "Trust: loads AGENTS.md, allows /yolo, and remembers " +
        "'always allow' choices for THIS project only.\n" +
        "Don't trust: every edit/command asks first, AGENTS.md is " +
        "ignored, nothing is remembered. (Run /trust later to change.)",
      hint: "[Y] Trust this project    [N] Don't trust (ask for everything)",
    });

    if (decision !== false) {
      trust.trust();
      void updateStatus();
      conversation.addNotice(`Trusted: ${trust.root}`);
    } else {
      conversation.addNotice(
        "Not trusted: Forge will ask before every edit or command."
      );
    }
  }

  const pendingImages: ImageInput[] = [];

  async function pasteImage(): Promise<void> {
    if (pendingImages.length >= 4) {
      conversation.addNotice("At most 4 images per message.");
      return;
    }

    const { image, reason } = await readClipboardImageDetailed();

    if (!image) {
      conversation.addNotice(
        `Could not attach a clipboard image: ${reason}.\n` +
          "Alternatives: /image <path> (or drag a file into the prompt, or mention it as @path.png)."
      );
      return;
    }

    image.name = `clipboard-${pendingImages.length + 1}.png`;
    pendingImages.push(image);
    conversation.addNotice(
      `Attached image ${pendingImages.length} (${Math.round(
        (image.data.length * 3) / 4 / 1024
      )} KB). It is sent with your next message. /image clear removes it.`
    );
  }

  async function imageCommand(arg: string): Promise<void> {
    if (arg === "clear") {
      pendingImages.length = 0;
      conversation.addNotice("Cleared attached images.");
      return;
    }

    if (arg) {
      if (pendingImages.length >= 4) {
        conversation.addNotice("At most 4 images per message.");
        return;
      }

      const file = await loadImageFile(arg.replace(/^["']|["']$/g, "").replace(/\\ /g, " "));

      if (!file) {
        conversation.addNotice(
          `Cannot read "${arg}": it must be an existing png, jpg, gif or webp file under 8 MB.`
        );
        return;
      }

      pendingImages.push(file);
      conversation.addNotice(
        `Attached ${file.name}. It is sent with your next message. /image clear removes it.`
      );
      return;
    }

    await pasteImage();
  }

  async function modelCommand(args: string[]): Promise<void> {
    const installed = await listModels();
    const choices = await refreshModelChoices();
    const slots = ["plan", "build"] as const;

    if (args[0] === "tune") {
      const base = args[1];

      if (!base) {
        conversation.addNotice(
          "Usage: /model tune <base-model> [context, e.g. 32768 or 32k]\n" +
            "Builds a Forge-tuned variant (16k context by default, low temperature, " +
            "Forge system prompt) from any Ollama model and switches to it. " +
            "Pulls the base model if needed."
        );
        return;
      }

      if (busy) {
        conversation.addNotice("Wait for the current task to finish.");
        return;
      }

      busy = true;
      activity.content = `Building tuned model from ${base}...`;
      conversation.addNotice(
        `Building a tuned model from ${base} (this may download it)...`
      );

      try {
        const result = await buildTunedModel(
          base,
          (line) => {
            activity.content = `ollama: ${line.slice(0, 80)}`;
          },
          undefined,
          undefined,
          parseNumCtx(args[2]) ?? parseNumCtx(process.env.FORGE_NUM_CTX)
        );

        if (!result.ok) {
          conversation.addNotice(`Tune failed: ${result.error}`);
          return;
        }

        busy = false;
        await modelCommand([result.tag]);
      } finally {
        busy = false;
        activity.content = IDLE_HINT;
      }

      return;
    }

    if (args[0] === "vision") {
      if (!args[1]) {
        const vision = await resolveVisionModel();
        conversation.addNotice(
          `Vision model: ${vision.model ?? "none found"}\n` +
            "Usage: /model vision <name>"
        );
        return;
      }

      saveSettings({ ...loadSettings(), visionModel: args[1] });
      conversation.addNotice(`Vision model set: ${args[1]}.`);
      return;
    }

    if (args.length === 0) {
      conversation.addNotice(
        "MODEL\n" +
          `Plan:  ${session.getModel("plan")}\n` +
          `Build: ${session.getModel("build")}\n\n` +
          (choices.length
            ? "Available (type /model <text> to filter):\n" +
              choices.map((m) => `  ${m.ref}  [${m.provider}]`).join("\n")
            : "Could not list models.") +
          "\n\nHosted providers: forge provider add <openai|anthropic|gemini|openrouter|groq|...> --key <key>" +
          "\nUsage: /model <name> | /model plan|build <name> | /model tune <base> | /model vision <name>"
      );
      return;
    }

    const slot = (slots as readonly string[]).includes(args[0])
      ? (args[0] as "plan" | "build")
      : "all";
    const name = slot === "all" ? args[0] : args[1];

    if (!name) {
      conversation.addNotice(`Usage: /model ${slot} <name>`);
      return;
    }

    if (busy) {
      conversation.addNotice("Wait for the current task to finish.");
      return;
    }

    let chosen = name;

    if (providerOf(name) !== LOCAL_PROVIDER) {
      try {
        resolveModel(name);
      } catch (error) {
        conversation.addNotice(String(error instanceof Error ? error.message : error));
        return;
      }
    } else {
      const local = name.replace(/^ollama\//, "");
      // Accept "forge-fast" for "forge-fast:latest".
      const match = installed?.find(
        (m) => m === local || m === `${local}:latest`
      );

      if (installed && !match) {
        conversation.addNotice(
          `Model not installed: ${local}. Run /model to list available models.`
        );
        return;
      }

      chosen = match ?? local;
    }

    session.setModel(chosen, slot);

    const settings = loadSettings();
    if (slot === "all") {
      settings.model = chosen;
      delete settings.planModel;
      delete settings.buildModel;
    } else if (slot === "plan") {
      settings.planModel = chosen;
    } else {
      settings.buildModel = chosen;
    }
    saveSettings(settings);

    updateModeUI();
    conversation.addNotice(
      `Model set (${slot}): ${chosen}. Saved for future sessions.` +
        (chosen.startsWith("forge-") || providerOf(chosen) !== LOCAL_PROVIDER
          ? ""
          : `\nTip: /model tune ${chosen} builds a Forge-tuned variant ` +
            "(16k context, tuned for tool use).")
    );
    updateContextMeter();
  }

  async function submit(
    raw: string,
    display?: string,
    onlyTools?: string[]
  ): Promise<void> {
    if (approval.pending) {
      return;
    }
    const prompt = raw.trim();

    if (!prompt || busy) {
      return;
    }

    // An aborted stream never emits message.end.
    streaming?.finish();
    streaming = null;
    streamedText = "";
    streamedFinal = null;

    hideMenu();

    if (prompt === "/exit" || prompt === "/quit") {
      renderer.destroy();
      return;
    }

    if (prompt === "/clear") {
      clearConversation();
      return;
    }

    if (prompt === "/copy" || prompt.startsWith("/copy ")) {
      await copyCommand(prompt.slice(5).trim().toLowerCase());
      resetComposer();
      return;
    }

    if (prompt === "/mcp") {
      const servers = mcpStatus();
      conversation.addNotice(
        "MCP SERVERS" +
          (trust.isTrusted() ? "" : " (project config ignored: not trusted)") +
          "\n" +
          (servers.length
            ? servers
                .map((s) =>
                  s.state === "connected"
                    ? `  ${s.name} - ${s.tools.length} tools  [${s.source}]${s.sandboxed ? " [sandboxed]" : ""}`
                    : `  ${s.name} - failed: ${s.error}  [${s.source}]`
                )
                .join("\n")
            : "None configured. Add servers to ~/.forge/mcp.json or .forge/mcp.json.")
      );
      resetComposer();
      return;
    }

    if (prompt === "/skills" || prompt === "/agents") {
      const skills = prompt === "/skills";
      const items = skills ? loadSkills() : loadAgents();
      conversation.addNotice(
        (skills ? "SKILLS" : "AGENTS") +
          (trust.isTrusted() ? "" : " (project files ignored: not trusted)") +
          "\n" +
          (items.length
            ? items
                .map((i) => `  ${i.name} - ${i.description.slice(0, 80)}  [${i.source}]`)
                .join("\n")
            : `None found. Add .forge/${skills ? "skills/<name>/SKILL.md" : "agents/<name>.md"}.`)
      );
      resetComposer();
      return;
    }

    if (prompt.startsWith("/skill ") || prompt.startsWith("/agent ")) {
      const isSkill = prompt.startsWith("/skill ");
      const [name, ...rest] = prompt.slice(prompt.indexOf(" ") + 1).trim().split(/\s+/);
      const task = rest.join(" ");
      const known = (isSkill ? loadSkills() : loadAgents()).some((i) => i.name === name);
      resetComposer();

      if (!known) {
        conversation.addNotice(
          `Unknown ${isSkill ? "skill" : "agent"}: ${name}. ` +
            `Use /${isSkill ? "skills" : "agents"} to list them.`
        );
        return;
      }

      if (!isSkill && !task) {
        conversation.addNotice(`Usage: /agent ${name} <task>`);
        return;
      }

      if (session.getMode() !== "build") {
        switchMode("build");
      }

      await submit(
        isSkill
          ? `Call use_skill with name "${name}", then follow its instructions` +
              (task ? ` for this task: ${task}` : " for the current work.")
          : `Call run_agent with agent "${name}" and this task: ${task}\n` +
              "Then report its result.",
        prompt
      );
      return;
    }

    if (prompt === "/compact") {
      const result = busy ? null : session.compact();
      if (result) checkpoints.detachConversation();
      conversation.addNotice(
        busy
          ? "Wait for the current task to finish."
          : result
            ? `Compacted history: ${result.before} → ${result.after} chars.`
            : "Nothing to compact yet."
      );
      persistSession();
      updateContextMeter();
      resetComposer();
      return;
    }

    if (prompt === "/sessions") {
      const all = listSessions(trust.root, session.getProfile()).slice(0, 10);
      conversation.addNotice(
        all.length
          ? "SESSIONS (use /resume <n>)\n" +
              all.map((s, i) => `${i + 1}. ${describe(s)}`).join("\n")
          : "No saved sessions for this project."
      );
      resetComposer();
      return;
    }

    if (prompt === "/resume" || prompt.startsWith("/resume ")) {
      const all = listSessions(trust.root, session.getProfile());
      const n = Number.parseInt(prompt.slice(7).trim() || "1", 10);
      const saved = all[n - 1];

      if (busy) {
        conversation.addNotice("Wait for the current task to finish.");
      } else if (!saved) {
        conversation.addNotice(
          all.length
            ? "No such session. Use /sessions to list them."
            : "No saved sessions for this project."
        );
      } else {
        resumeSession(saved);
      }
      resetComposer();
      return;
    }

    if (prompt === "/diff") {
      conversation.addNotice(
        changeLog.count
          ? `CHANGES (${changeLog.files().length} file(s))\n\n` +
              changeLog.diff()
          : "No file changes by Forge this session. " +
              "(Changes made by run_command are not tracked; use git diff.)"
      );
      resetComposer();
      return;
    }

    if (prompt === "/undo") {
      if (busy) {
        conversation.addNotice("Wait for the current task to finish.");
      } else {
        conversation.addNotice(changeLog.undo());
        void updateStatus();
      }
      resetComposer();
      return;
    }

    if (prompt === "/rules" || prompt.startsWith("/rules ")) {
      const words = prompt.slice(6).trim().split(/\s+/).filter(Boolean);
      resetComposer();

      try {
        conversation.addNotice(
          words[0] === "check"
            ? checkCall(words[1] ?? "", words.slice(2).join(" "))
            : "RULES\n\n" + describeRules() + "\n\nChange with: forge rules add|rm|check (see docs/safety.md)"
        );
      } catch (error) {
        conversation.addNotice(error instanceof Error ? error.message : String(error));
      }

      return;
    }

    if (prompt === "/rewind" || prompt.startsWith("/rewind ")) {
      resetComposer();
      rewindCommand(prompt.slice(7).trim().split(/\s+/).filter(Boolean));
      return;
    }

    if (prompt === "/doctor") {
      resetComposer();
      conversation.addNotice("DOCTOR\n\n" + formatDoctor(await runDoctor()));
      return;
    }

    if (prompt === "/audit" || prompt.startsWith("/audit ")) {
      const arg = prompt.slice(6).trim();
      const entries = readAudit({
        root: resolveProjectRoot(),
        deniedOnly: arg === "denied",
        limit: /^\d+$/.test(arg) ? Number(arg) : 20,
      });
      conversation.addNotice("AUDIT LOG\n\n" + formatAudit(entries));
      resetComposer();
      return;
    }

    if (prompt === "/trust") {
      resetComposer();
      await askTrust();
      return;
    }

    if (prompt === "/yolo") {
      if (!toolRegistry.isTrusted()) {
        conversation.addNotice(
          "/yolo needs a trusted project. Run /trust first."
        );
        resetComposer();
        return;
      }
      const on = !toolRegistry.isYolo();
      toolRegistry.setYolo(on);
      void updateStatus();
      conversation.addNotice(
        on
          ? "YOLO on: edits and commands run WITHOUT approval " +
              "(protected paths and shell metacharacters are still blocked). " +
              "Type /yolo again to turn it off."
          : "YOLO off: approvals are required again."
      );
      resetComposer();
      return;
    }

    if (prompt === "/permissions" || prompt === "/permissions clear") {
      if (prompt.endsWith("clear")) {
        toolRegistry.clearGrants();
      }
      const grants = toolRegistry.getGrants();
      conversation.addNotice(
        "PERMISSIONS\n" +
          `Project: ${trust.root}\n` +
          `Trusted: ${trust.isTrusted() ? "yes" : "no"}\n` +
          `Trusted project: ${trust.isTrusted() ? "yes" : "no (/trust)"}\n` +
        `YOLO: ${toolRegistry.isYolo() ? "on" : "off"}\n` +
          (grants.length
            ? "Always allowed:\n" + grants.map((g) => `  ${g}`).join("\n")
            : "No 'always allow' grants.")
      );
      resetComposer();
      return;
    }

    if (prompt === "/init") {
      resetComposer();

      if (session.getMode() !== "build") {
        switchMode("build");
      }

      conversation.addNotice(
        "Scanning the repository to write AGENTS.md. " +
          "You will be asked to approve the file."
      );

      let initPrompt: string;

      try {
        initPrompt = await buildInitPrompt();
      } catch (error) {
        conversation.addError(
          error instanceof Error ? error.message : String(error)
        );
        return;
      }

      await submit(initPrompt, "/init", [
        "create_file",
        "edit_file",
        "read_file",
      ]);
      return;
    }

    if (prompt === "/plan") {
      switchMode("plan");
      resetComposer();
      return;
    }

    if (prompt === "/build") {
      switchMode("build");
      resetComposer();

      if (session.getPlan()) {
        await submit(
          "Implement the approved plan step by step, " +
            "then verify it.",
          "/build"
        );
      }

      return;
    }

    if (prompt === "/theme" || prompt.startsWith("/theme ")) {
      const wanted = prompt.slice(6).trim();

      if (!wanted || !(wanted in THEMES)) {
        conversation.addNotice(
          `Current theme: ${themeName}\nAvailable: ${Object.keys(THEMES).join(", ")}\n` +
            "Usage: /theme <name>  (applies on next launch)"
        );
      } else {
        saveSettings({ ...loadSettings(), theme: wanted });
        conversation.addNotice(
          `Theme set to ${wanted}. Restart Forge to apply it.`
        );
      }

      resetComposer();
      return;
    }

    if (prompt === "/setup") {
      const report = await checkEnvironment(session.getModel(session.getMode()));

      conversation.addNotice(
        (report.ok ? "ENVIRONMENT OK\n" : "SETUP NEEDED\n") +
          report.lines.join("\n")
      );
      resetComposer();
      return;
    }

    if (prompt === "/status") {
      const stats = session.getStats();
      const usage = session.getUsage();

      conversation.addNotice(
        "SESSION\n" +
        `Profile: ${session.getProfile()}\n` +
        `Mode: ${MODE_STYLE[session.getMode()].label}\n` +
        `YOLO: ${toolRegistry.isYolo() ? "on" : "off"}\n` +
        `Instructions: ${
          loadInstructions(
            process.cwd(),
            undefined,
            trust.isTrusted()
          ).sources.join(", ") ||
          "none (run /init)"
        }\n` +
        `Theme: ${themeName}\n` +
        `Tokens: ${usage.promptTokens} in / ${usage.completionTokens} out ` +
        `(last prompt ${usage.lastPrompt})\n` +
        `Completed turns: ${session.getTurnCount()}\n` +
        `Retained: ${stats.retainedTurns}\n` +
        `Omitted: ${stats.omittedTurns}\n` +
        `Context: ${stats.estimatedContextChars}/` +
        `${stats.contextBudgetChars} chars`
      );

      resetComposer();
      return;
    }

    if (prompt === "/help") {
      conversation.addNotice(
        "COMMANDS\n" +
        SLASH_COMMANDS.map(
          (command) =>
            `${command.name.padEnd(10)} ${command.description}`
        ).join("\n") +
        "\n\nKEYS\n" +
        "Shift+Tab  Switch plan / build mode\n" +
        "@path      Tag a file (Tab/Enter to pick)\n" +
        "↑ / ↓      Prompt history\n" +
        "PgUp/PgDn  Scroll conversation\n" +
        "Esc        Interrupt running request\n" +
        "Ctrl+C     Interrupt, clear input, or press twice to quit\n" +
        "Ctrl+Y     Copy last response\n" +
        "Ctrl+L     Clear conversation"
      );

      resetComposer();
      return;
    }

    if (prompt === "/tools") {
      conversation.addNotice(
        "AVAILABLE TOOLS\n" +
        session.getToolNames().map(
          (name) => `• ${name}`
        ).join("\n") +
        (session.getMode() === "plan"
          ? "\n\nPlan mode is read-only."
          : "\n\nWrite tools ask for approval before running.")
      );

      resetComposer();
      return;
    }

    if (prompt === "/image" || prompt.startsWith("/image ")) {
      resetComposer();
      await imageCommand(prompt.slice(6).trim());
      return;
    }

    if (prompt === "/model" || prompt.startsWith("/model ")) {
      const args = prompt.slice(6).trim().split(/\s+/).filter(Boolean);
      resetComposer();
      await modelCommand(args);
      return;
    }

    // `!cmd` runs a command directly; the model sees its output next turn.
    if (prompt.startsWith("!") && !display) {
      resetComposer();
      header.visible = false;
      history.push(prompt);
      conversation.addUser(prompt);
      activity.content = `Running ${prompt.slice(1).trim()}...`;
      const run = await runUserShell(prompt.slice(1));
      conversation.addNotice(`${run.ok ? "" : "FAILED  "}$ ${run.command}\n${run.output}`);
      shellContexts.push(shellContext(run));
      activity.content = IDLE_HINT;
      void updateStatus();
      return;
    }

    // Custom commands (.forge/commands/<name>.md) expand into a prompt.
    const expanded = display ? null : expandCommand(prompt);

    if (expanded) {
      resetComposer();
      void submit(expanded, prompt);
      return;
    }

    if (prompt.startsWith("/")) {
      conversation.addNotice(
        `Unknown command: ${prompt}\n` +
        "Use /help to list commands."
      );

      resetComposer();
      return;
    }

    // First real prompt transitions the interface
    // from welcome screen to conversation layout.
    header.visible = false;

    history.push(display ?? prompt);
    checkpoints.record(display ?? prompt, session.getTurnCount(), changeLog.mark());
    busy = true;
    abortController = new AbortController();
    const { signal } = abortController;
    resetComposer();

    conversation.addUser(display ?? prompt);
    activity.content = "Thinking...  ·  Esc to interrupt";

    try {
      const expanded = await expandMentions(prompt, fileSet);

      if (expanded.attachments.length > 0) {
        conversation.addNotice(
          "Attached: " +
            expanded.attachments
              .map(
                (a) =>
                  a.path + (a.truncated ? " (truncated)" : "")
              )
              .join(", ")
        );
      }

      let images = [...pendingImages, ...expanded.images];
      let visionModel: string | undefined;

      if (images.length > 0) {
        const vision = await resolveImageModel(session.getModel(session.getMode()));

        if (!vision.model) {
          // Don't lose the prompt: answer from the text and say why.
          conversation.addNotice(
            `${VISION_SETUP_HINT}\nSending your message without the image(s).`
          );
          images = [];
          pendingImages.length = 0;
        } else {
          visionModel = vision.model;
          conversation.addNotice(
            `Sending ${images.length} image(s) with ${visionModel}`
          );
          pendingImages.length = 0;
        }
      }

      const shellNotes = shellContexts.splice(0).join("\n\n");

      await session.send(shellNotes ? `${shellNotes}\n\n${expanded.prompt}` : expanded.prompt, signal, {
        images,
        model: visionModel,
        onlyTools,
      });
    } catch (error) {
      if (signal.aborted) {
        conversation.addNotice("Interrupted.");
        activity.content = "Interrupted";
      } else {
        const message =
          error instanceof Error
            ? error.message
            : String(error);

        conversation.addError(message);
        activity.content = "Task failed";
      }
    } finally {
      busy = false;
      abortController = null;
      runningTools.clear();

      // Never leave a stale "Thinking · step N" after the turn has ended.
      if (!signal.aborted && /^Thinking/.test(String(activity.content))) {
        activity.content = "Ready";
      }

      updateContextMeter();
      input.focus();
      void refreshFiles();
    }
  }

  // ----------------------------------------------
  // Input events
  // ----------------------------------------------

  input.onContentChange = () => {
    selectedIndex = 0;
    menuDismissed = false;
    updateMenu(input.plainText);
  };

  renderer.keyInput.on("keypress", (key) => {
    if (key.ctrl && key.name === "c") {
      key.preventDefault();

      const selected = renderer.getSelection()?.getSelectedText();

      if (selected?.trim()) {
        void copyText(selected).then(() => {
          activity.content = `Copied ${selected.length} chars to clipboard`;
        });
        renderer.clearSelection();
        return;
      }

      if (busy || approval.pending) {
        interrupt();
      } else if (input.plainText) {
        setInput("");
      } else if (Date.now() - lastCtrlC < 1_500) {
        renderer.destroy();
      } else {
        lastCtrlC = Date.now();
        activity.content = "Press Ctrl+C again to quit";
      }

      return;
    }

    if (approval.pending) {
      return;
    }

    if (key.name === "pageup" || key.name === "pagedown") {
      key.preventDefault();
      conversation.scroll.scrollBy(
        key.name === "pageup" ? -0.5 : 0.5,
        "viewport"
      );
      return;
    }

    if (key.name === "tab" && key.shift && !busy) {
      key.preventDefault();
      switchMode(session.getMode() === "plan" ? "build" : "plan");
      return;
    }

    if (key.ctrl && key.name === "v" && !busy) {
      key.preventDefault();
      void pasteImage();
      return;
    }

    if (key.ctrl && key.name === "y" && !busy) {
      key.preventDefault();
      void copyCommand("");
      return;
    }

    if (key.ctrl && key.name === "l" && !busy) {
      key.preventDefault();
      clearConversation();
      return;
    }

    const isEscape = key.name === "escape" || key.name === "esc";

    if (busy) {
      if (isEscape) {
        key.preventDefault();
        interrupt();
      }

      return;
    }

    if (!menu.visible || items.length === 0) {
      if (
        (key.name === "up" || key.name === "down") &&
        !input.plainText.includes("\n")
      ) {
        const recalled =
          key.name === "up"
            ? history.previous(input.plainText)
            : history.next();

        if (recalled !== null) {
          key.preventDefault();
          menuDismissed = true;
          setInput(recalled);
        }
      }

      return;
    }

    if (key.name === "down") {
      key.preventDefault();
      moveSelection(1);
      return;
    }

    if (key.name === "up") {
      key.preventDefault();
      moveSelection(-1);
      return;
    }

    if (key.name === "tab") {
      key.preventDefault();

      const item = items[selectedIndex];

      if (item?.value) {
        if (menuMode === "file") {
          setInput(completeMention(input.plainText, item.value));
        } else {
          writeInput(item.value);
          menuDismissed = true;
          hideMenu();
        }
      }

      return;
    }

    if (isEscape) {
      key.preventDefault();
      menuDismissed = true;
      hideMenu();
      activity.content = IDLE_HINT;
    }
  });

  input.onSubmit = () => {
    const value = input.plainText;
    const item =
      menu.visible && items.length > 0
        ? items[selectedIndex]
        : undefined;

    if (item && menuMode === "file") {
      setInput(completeMention(value, item.value));
      return;
    }

    // A trailing backslash continues the prompt on a new line.
    if (!item && value.endsWith("\\")) {
      writeInput(value.slice(0, -1) + "\n");
      return;
    }

    menuDismissed = true;
    hideMenu();

    void submit(item ? item.value : value);
  };

  updateContextMeter();
  updateModeUI();
  setTimeout(() => void updateStatus(), 0);
  input.focus();

  if (process.argv.includes("--continue")) {
    const latest = listSessions(trust.root, session.getProfile())[0];

    if (latest) {
      resumeSession(latest);
    } else {
      conversation.addNotice("No saved session to continue.");
    }
  }

  if (!trust.isTrusted()) {
    await askTrust();
  }
}

startTUI().catch((error) => {
  process.stderr.write(
    `Forge TUI error: ${String(error)}\n`
  );
  process.exitCode = 1;
});
