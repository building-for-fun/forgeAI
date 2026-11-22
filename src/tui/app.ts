
import {
  BoxRenderable,
  InputRenderable,
  InputRenderableEvents,
  ScrollBoxRenderable,
  TextRenderable,
  createCliRenderer,
} from "@opentui/core";

import { createAgentSession } from "../agent";
import { model } from "../llm";
import type { AgentEvent } from "../session/events";

import {
  findCommands,
  SLASH_COMMANDS,
} from "./commands";

// --------------------------------------------------
// Theme
// --------------------------------------------------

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

// --------------------------------------------------
// Configuration
// --------------------------------------------------

const READ_ONLY_TOOLS = [
  "read_file",
  "list_files",
  "search_files",
  "git_status",
  "git_diff",
];

const MAX_DISPLAY_CHARS = 30_000;

// --------------------------------------------------
// Application
// --------------------------------------------------

export async function startTUI(): Promise<void> {
  const renderer = await createCliRenderer({
    exitOnCtrlC: true,
    backgroundColor: theme.background,
    consoleMode: "console-overlay",
  });

  let busy = false;
  let transcript = "";
  let selectedIndex = 0;
  let matches = findCommands("/");
  let menuDismissed = false;

  // ------------------------------------------------
  // Root layout
  // ------------------------------------------------

  const root = new BoxRenderable(renderer, {
    id: "forge-root",
    width: "100%",
    height: "100%",
    flexDirection: "column",
    backgroundColor: theme.background,
    padding: 2,
    gap: 1,
  });

  // ------------------------------------------------
  // Header
  // ------------------------------------------------

  const header = new BoxRenderable(renderer, {
    id: "forge-header",
    width: "100%",
    flexDirection: "column",
    alignItems: "center",
    gap: 1,
    padding: 1,
  });

  const logo = new TextRenderable(renderer, {
    id: "forge-logo",
    content: "◆ FORGE",
    fg: theme.highlight,
  });

  const subtitle = new TextRenderable(renderer, {
    id: "forge-subtitle",
    content: "Local intelligence. Developer control.",
    fg: theme.muted,
  });

  header.add(logo);
  header.add(subtitle);

  // ------------------------------------------------
  // Conversation
  // ------------------------------------------------

  const conversation = new ScrollBoxRenderable(renderer, {
    id: "forge-conversation",
    width: "100%",
    flexGrow: 1,
    scrollY: true,
    stickyScroll: true,
    stickyStart: "bottom",
  });

  const conversationText = new TextRenderable(renderer, {
    id: "forge-conversation-text",
    width: "100%",
    wrapMode: "word",
    content:
      "Welcome to Forge.\n" +
      "Ask a question about this repository to begin.",
    fg: theme.foreground,
  });

  conversation.add(conversationText);

  // ------------------------------------------------
  // Command picker
  // ------------------------------------------------

  const menu = new BoxRenderable(renderer, {
    id: "forge-command-menu",
    width: "100%",
    flexDirection: "column",
    backgroundColor: theme.menu,
    padding: 1,
    gap: 0,
  });

  menu.visible = false;

  // Pre-create rows instead of rebuilding them
  // every time the input changes.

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
      id: `forge-command-name-${index}`,
      content: "",
      width: 12,
      fg: theme.highlight,
    });

    const description = new TextRenderable(renderer, {
      id: `forge-command-description-${index}`,
      content: "",
      flexGrow: 1,
      fg: theme.muted,
      truncate: true,
    });

    row.add(name);
    row.add(description);
    menu.add(row);

    return {
      row,
      name,
      description,
    };
  });

  // ------------------------------------------------
  // Composer
  // ------------------------------------------------

  const composer = new BoxRenderable(renderer, {
    id: "forge-composer",
    width: "100%",
    flexDirection: "column",
    backgroundColor: theme.panel,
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
    id: "forge-model",
    content: `Read-only  ·  ${model}  ·  Ollama`,
    fg: theme.accent,
  });

  composer.add(input);
  composer.add(modelInfo);

  // ------------------------------------------------
  // Activity status
  // ------------------------------------------------

  const activity = new TextRenderable(renderer, {
    id: "forge-activity",
    content: "Ready  ·  Enter submit  ·  /help commands",
    fg: theme.muted,
  });

  // ------------------------------------------------
  // Footer
  // ------------------------------------------------

  const footer = new BoxRenderable(renderer, {
    id: "forge-footer",
    width: "100%",
    flexDirection: "row",
    justifyContent: "space-between",
  });

  const projectInfo = new TextRenderable(renderer, {
    id: "forge-project",
    content: process.cwd(),
    fg: theme.muted,
  });

  const version = new TextRenderable(renderer, {
    id: "forge-version",
    content: "Forge v0.1.0",
    fg: theme.muted,
  });

  footer.add(projectInfo);
  footer.add(version);

  // ------------------------------------------------
  // Assemble layout
  // ------------------------------------------------

  root.add(header);
  root.add(conversation);
  root.add(menu);
  root.add(composer);
  root.add(activity);
  root.add(footer);

  renderer.root.add(root);

  // ------------------------------------------------
  // Conversation helpers
  // ------------------------------------------------

  function appendMessage(message: string): void {
    transcript += `${message}\n\n`;

    // Limit only the displayed transcript.
    // AgentSession retains its own history.

    if (transcript.length > MAX_DISPLAY_CHARS) {
      transcript =
        "[Earlier display output omitted]\n\n" +
        transcript.slice(-MAX_DISPLAY_CHARS);
    }

    conversationText.content = transcript;
  }

  // ------------------------------------------------
  // Command menu helpers
  // ------------------------------------------------

  function hideMenu(): void {
    menu.visible = false;
  }

  function updateMenu(value: string): void {
    matches = findCommands(value);

    const shouldShow =
      !busy &&
      !menuDismissed &&
      value.startsWith("/") &&
      matches.length > 0;

    menu.visible = shouldShow;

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

    if (shouldShow) {
      activity.content =
        "↑↓ Navigate  ·  Tab Complete  ·  Enter Run  ·  Esc Close";
    } else if (!busy) {
      activity.content =
        "Ready  ·  Enter submit  ·  /help commands";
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

  function completeSelection(): void {
    const command = matches[selectedIndex];

    if (!command) {
      return;
    }

    // Assigning input.value may emit INPUT.
    // Hide explicitly afterward.
    input.value = command.name;
    menuDismissed = true;
    hideMenu();
    input.focus();
  }

  function resetComposer(): void {
    hideMenu();
    menuDismissed = false;
    selectedIndex = 0;
    input.value = "";
    input.focus();
  }

  // ------------------------------------------------
  // Agent events
  // ------------------------------------------------

  function handleAgentEvent(event: AgentEvent): void {
    switch (event.type) {
      case "iteration.started": {
        activity.content =
          `Thinking  ·  step ${event.iteration}/` +
          `${event.maxIterations}`;
        break;
      }

      case "tool.started": {
        activity.content = `Running ${event.name}...`;

        appendMessage(`◇ ${event.name}`);
        break;
      }

      case "tool.completed": {
        activity.content =
          `${event.name}: ${event.status}`;
        break;
      }

      case "turn.completed": {
        appendMessage(`FORGE\n${event.content}`);

        activity.content = "Ready";
        break;
      }
    }
  }

  // ------------------------------------------------
  // Agent session
  // ------------------------------------------------

  const session = createAgentSession({
    onEvent: handleAgentEvent,
    allowedTools: READ_ONLY_TOOLS,
  });

  // ------------------------------------------------
  // Command execution
  // ------------------------------------------------

  async function submit(raw: string): Promise<void> {
    const prompt = raw.trim();

    if (!prompt || busy) {
      return;
    }

    hideMenu();

    // Exit
    if (prompt === "/exit" || prompt === "/quit") {
      renderer.destroy();
      return;
    }

    // Clear conversation
    if (prompt === "/clear") {
      session.clear();

      transcript = "";
      conversationText.content = "Conversation cleared.";

      activity.content = "Ready";
      resetComposer();
      return;
    }

    // Session status
    if (prompt === "/status") {
      const stats = session.getStats();

      appendMessage(
        "SESSION\n" +
        `Completed turns: ${session.getTurnCount()}\n` +
        `Retained in last context: ${stats.retainedTurns}\n` +
        `Omitted from last context: ${stats.omittedTurns}\n` +
        `Estimated request: ${stats.estimatedContextChars}/` +
        `${stats.contextBudgetChars} chars`
      );

      resetComposer();
      return;
    }

    // Help
    if (prompt === "/help") {
      appendMessage(
        "COMMANDS\n" +
        SLASH_COMMANDS.map(
          (command) =>
            `${command.name.padEnd(10)} ${command.description}`
        ).join("\n")
      );

      resetComposer();
      return;
    }

    // Available tools
    if (prompt === "/tools") {
      appendMessage(
        "AVAILABLE TOOLS\n" +
        READ_ONLY_TOOLS.map(
          (name) => `  • ${name}`
        ).join("\n") +
        "\n\nWrite tools are not enabled in this TUI yet."
      );

      resetComposer();
      return;
    }

    // Model information
    if (prompt === "/model") {
      appendMessage(
        "MODEL\n" +
        `Name: ${model}\n` +
        "Provider: Ollama\n" +
        "Mode: Read-only"
      );

      resetComposer();
      return;
    }

    // Unknown slash command
    if (prompt.startsWith("/")) {
      appendMessage(
        `Unknown command: ${prompt}\n` +
        "Type /help to see available commands."
      );

      resetComposer();
      return;
    }

    // ----------------------------------------------
    // Send user prompt to the agent
    // ----------------------------------------------

    busy = true;
    resetComposer();

    appendMessage(`YOU\n${prompt}`);

    activity.content = "Thinking...";

    try {
      await session.send(prompt);

      // The final response is rendered
      // by the turn.completed event.
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : String(error);

      appendMessage(`ERROR\n${message}`);
      activity.content = "Task failed";
    } finally {
      busy = false;
      input.focus();
    }
  }

  // ------------------------------------------------
  // Input changes: live slash-command filtering
  // ------------------------------------------------

  input.on(
    InputRenderableEvents.INPUT,
    (value: string) => {
      selectedIndex = 0;
      menuDismissed = false;
      updateMenu(value);
    }
  );

  // ------------------------------------------------
  // Keyboard navigation
  // ------------------------------------------------

  renderer.keyInput.on("keypress", (key) => {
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

      completeSelection();
      return;
    }

    if (key.name === "escape" || key.name === "esc") {
      key.preventDefault();

      menuDismissed = true;
      hideMenu();

      activity.content =
        "Ready  ·  Enter submit  ·  /help commands";

      return;
    }
  });

  // ------------------------------------------------
  // Enter: execute selected command or user prompt
  // ------------------------------------------------

  input.on(
    InputRenderableEvents.ENTER,
    (value: string) => {
      const selectedCommand =
        menu.visible && matches.length > 0
          ? matches[selectedIndex]
          : undefined;

      const prompt = selectedCommand
        ? selectedCommand.name
        : value;

      menuDismissed = true;
      hideMenu();

      void submit(prompt);
    }
  );

  // ------------------------------------------------
  // Initial focus
  // ------------------------------------------------

  input.focus();
}

// --------------------------------------------------
// Application entry point
// --------------------------------------------------

startTUI().catch((error) => {
  process.stderr.write(
    `Forge TUI error: ${String(error)}\n`
  );

  process.exitCode = 1;
});
