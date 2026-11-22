
import {
  BoxRenderable,
  InputRenderable,
  InputRenderableEvents,
  TextRenderable,
  createCliRenderer,
} from "@opentui/core";

import { createAgentSession } from "../agent";
import { model } from "../llm";
import type { AgentEvent } from "../session/events";

import { ConversationView, type ToolRow } from "./conversation";
import { findCommands, SLASH_COMMANDS } from "./commands";

import { toolRegistry } from "../tools";
import { TuiApproval } from "./approval";

const theme = {
  background: "#101a16",
  panel: "#23372d",
  menu: "#24392f",
  foreground: "#d4dcc9",
  muted: "#84978b",
  accent: "#d98db1",
  highlight: "#c7d1a9",
  selected: "#2cc9aa",
  selectedText: "#09241d",
};

const AGENT_TOOLS = [
  "read_file",
  "list_files",
  "search_files",
  "create_file",
  "edit_file",
  "git_status",
  "git_diff",
] as const;

export async function startTUI(): Promise<void> {
  const renderer = await createCliRenderer({
    exitOnCtrlC: true,
    backgroundColor: theme.background,
    consoleMode: "console-overlay",
  });

  let busy = false;
  let selectedIndex = 0;
  let matches = findCommands("/");
  let menuDismissed = false;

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

  const conversation = new ConversationView(renderer);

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

  const menuRows = SLASH_COMMANDS.map((_, index) => {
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
      width: 12,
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

  const input = new InputRenderable(renderer, {
    id: "forge-input",
    width: "100%",
    placeholder: "Ask Forge anything...",
    backgroundColor: theme.panel,
    focusedBackgroundColor: theme.panel,
    textColor: theme.foreground,
    cursorColor: theme.accent,
  });

  const modelInfo = new TextRenderable(renderer, {
    content: `Approval required for writes · ${model} · Ollama`,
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
    content: "Ready  ·  / commands",
    fg: theme.muted,
    flexShrink: 0,
  });

  const footer = new BoxRenderable(renderer, {
    id: "forge-footer",
    width: "100%",
    flexDirection: "row",
    justifyContent: "space-between",
    flexShrink: 0,
  });

  footer.add(
    new TextRenderable(renderer, {
      content: process.cwd(),
      fg: theme.muted,
    })
  );

  footer.add(
    new TextRenderable(renderer, {
      content: "Forge v0.1.0",
      fg: theme.muted,
    })
  );

  // ----------------------------------------------
  // Assemble
  // ----------------------------------------------

  root.add(header);
  root.add(conversation.scroll);
  root.add(approval.panel);
  root.add(menu);
  root.add(composer);
  root.add(activity);
  root.add(footer);

  renderer.root.add(root);

  // ----------------------------------------------
  // Command picker behavior
  // ----------------------------------------------

  function hideMenu(): void {
    menu.visible = false;
  }

  function updateMenu(value: string): void {
    matches = findCommands(value);

    const show =
      !busy &&
      !menuDismissed &&
      value.startsWith("/") &&
      matches.length > 0;

    menu.visible = show;

    if (
      selectedIndex < 0 ||
      selectedIndex >= matches.length
    ) {
      selectedIndex = 0;
    }

    menuRows.forEach((entry, index) => {
      const command = matches[index];

      entry.row.visible = Boolean(command);

      if (!command) {
        return;
      }

      const active = index === selectedIndex;

      entry.row.backgroundColor = active
        ? theme.selected
        : theme.menu;

      entry.name.content = command.name;
      entry.description.content = command.description;

      entry.name.fg = active
        ? theme.selectedText
        : theme.highlight;

      entry.description.fg = active
        ? theme.selectedText
        : theme.muted;
    });

    if (show) {
      activity.content =
        "↑↓ Navigate · Tab Complete · Enter Run · Esc Close";
    } else if (!busy) {
      activity.content = "Ready  ·  / commands";
    }
  }

  function moveSelection(direction: number): void {
    if (matches.length === 0) {
      return;
    }

    selectedIndex =
      (selectedIndex + direction + matches.length) %
      matches.length;

    updateMenu(input.value);
  }

  function resetComposer(): void {
    menuDismissed = false;
    selectedIndex = 0;
    hideMenu();
    input.value = "";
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

      case "turn.completed": {
        conversation.addAssistant(event.content);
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
    allowedTools: AGENT_TOOLS,
  });

  // ----------------------------------------------
  // Handle submitted commands and prompts
  // ----------------------------------------------

  async function submit(raw: string): Promise<void> {
    if (approval.pending) {
      return;
    }
    const prompt = raw.trim();

    if (!prompt || busy) {
      return;
    }

    hideMenu();

    if (prompt === "/exit" || prompt === "/quit") {
      renderer.destroy();
      return;
    }

    if (prompt === "/clear") {
      session.clear();
      conversation.clear();
      runningTools.clear();

      header.visible = true;
      activity.content = "Conversation cleared";
      resetComposer();
      return;
    }

    if (prompt === "/status") {
      const stats = session.getStats();

      conversation.addNotice(
        "SESSION\n" +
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
        ).join("\n")
      );

      resetComposer();
      return;
    }

    if (prompt === "/tools") {
      conversation.addNotice(
        "AVAILABLE TOOLS\n" +
        AGENT_TOOLS.map(
          (name) => `• ${name}`
        ).join("\n") +
        "\n\nWrite tools are disabled in the TUI."
      );

      resetComposer();
      return;
    }

    if (prompt === "/model") {
      conversation.addNotice(
        "MODEL\n" +
        `Name: ${model}\n` +
        "Provider: Ollama\n" +
        "Mode: Read-only"
      );

      resetComposer();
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

    busy = true;
    resetComposer();

    conversation.addUser(prompt);
    activity.content = "Thinking...";

    try {
      await session.send(prompt);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : String(error);

      conversation.addError(message);
      activity.content = "Task failed";
    } finally {
      busy = false;
      input.focus();
    }
  }

  // ----------------------------------------------
  // Input events
  // ----------------------------------------------

  input.on(
    InputRenderableEvents.INPUT,
    (value: string) => {
      selectedIndex = 0;
      menuDismissed = false;
      updateMenu(value);
    }
  );

  renderer.keyInput.on("keypress", (key) => {
    if (approval.pending) {
      return;
    } 

    if (!menu.visible || matches.length === 0) {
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

      const command = matches[selectedIndex];

      if (command) {
        input.value = command.name;
        menuDismissed = true;
        hideMenu();
      }

      return;
    }

    if (
      key.name === "escape" ||
      key.name === "esc"
    ) {
      key.preventDefault();
      menuDismissed = true;
      hideMenu();
      activity.content = "Ready  ·  / commands";
    }
  });

  input.on(
    InputRenderableEvents.ENTER,
    (value: string) => {
      const command =
        menu.visible && matches.length > 0
          ? matches[selectedIndex]
          : undefined;

      const prompt = command ? command.name : value;

      menuDismissed = true;
      hideMenu();

      void submit(prompt);
    }
  );

  input.focus();
}

startTUI().catch((error) => {
  process.stderr.write(
    `Forge TUI error: ${String(error)}\n`
  );
  process.exitCode = 1;
});
