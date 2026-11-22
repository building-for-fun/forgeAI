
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

const theme = {
  background: "#101a16",
  panel: "#23372d",
  foreground: "#d4dcc9",
  muted: "#84978b",
  accent: "#d98db1",
  highlight: "#c7d1a9",
};

const READ_ONLY_TOOLS = [
  "read_file",
  "list_files",
  "search_files",
  "git_status",
  "git_diff",
];

const MAX_DISPLAY_CHARS = 30_000;

export async function startTUI(): Promise<void> {
  const renderer = await createCliRenderer({
    exitOnCtrlC: true,
    backgroundColor: theme.background,
    consoleMode: "console-overlay",
  });

  let busy = false;
  let transcript = "";

  const root = new BoxRenderable(renderer, {
    id: "forge-root",
    width: "100%",
    height: "100%",
    flexDirection: "column",
    backgroundColor: theme.background,
    padding: 2,
    gap: 1,
  });

  const header = new BoxRenderable(renderer, {
    id: "forge-header",
    width: "100%",
    flexDirection: "column",
    alignItems: "center",
    gap: 1,
    padding: 1,
  });

  const logo = new TextRenderable(renderer, {
    content: "◆ FORGE",
    fg: theme.highlight,
  });

  const subtitle = new TextRenderable(renderer, {
    content: "Local intelligence. Developer control.",
    fg: theme.muted,
  });

  header.add(logo);
  header.add(subtitle);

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

  const activity = new TextRenderable(renderer, {
    id: "forge-activity",
    content: "Ready  ·  Enter submit  ·  /exit quit",
    fg: theme.muted,
  });

  const footer = new BoxRenderable(renderer, {
    id: "forge-footer",
    width: "100%",
    flexDirection: "row",
    justifyContent: "space-between",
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

  root.add(header);
  root.add(conversation);
  root.add(composer);
  root.add(activity);
  root.add(footer);

  renderer.root.add(root);

  function appendMessage(message: string): void {
    transcript += `${message}\n\n`;

    // Bound displayed text, not session history.
    if (transcript.length > MAX_DISPLAY_CHARS) {
      transcript =
        "[Earlier display output omitted]\n\n" +
        transcript.slice(-MAX_DISPLAY_CHARS);
    }

    conversationText.content = transcript;
  }

  function handleAgentEvent(event: AgentEvent): void {
    switch (event.type) {
      case "iteration.started":
        activity.content =
          `Thinking  ·  step ${event.iteration}/${event.maxIterations}`;
        break;

      case "tool.started":
        activity.content = `Running ${event.name}...`;
        appendMessage(`◇ ${event.name}`);
        break;

      case "tool.completed":
        activity.content =
          `${event.name}: ${event.status}`;
        break;

      case "turn.completed":
        appendMessage(`FORGE\n${event.content}`);
        activity.content = "Ready";
        break;
    }
  }

  const session = createAgentSession({
    onEvent: handleAgentEvent,
    allowedTools: READ_ONLY_TOOLS,
  });

  async function submit(raw: string): Promise<void> {
    const prompt = raw.trim();

    if (!prompt || busy) {
      return;
    }

    if (prompt === "/exit" || prompt === "/quit") {
      renderer.destroy();
      return;
    }

    if (prompt === "/clear") {
      session.clear();
      transcript = "";
      conversationText.content = "Conversation cleared.";
      activity.content = "Ready";
      input.value = "";
      return;
    }

    if (prompt === "/status") {
      const stats = session.getStats();

      appendMessage(
        `SESSION\n` +
        `Completed turns: ${session.getTurnCount()}\n` +
        `Retained in last context: ${stats.retainedTurns}\n` +
        `Estimated request: ${stats.estimatedContextChars}/` +
        `${stats.contextBudgetChars} chars`
      );

      input.value = "";
      return;
    }

    if (prompt === "/help") {
      appendMessage(
        "COMMANDS\n" +
        "/help    Show commands\n" +
        "/status  Show session statistics\n" +
        "/clear   Clear conversation\n" +
        "/exit    Exit Forge"
      );
      input.value = "";
      return;
    }

    busy = true;
    input.value = "";

    appendMessage(`YOU\n${prompt}`);

    activity.content = "Thinking...";

    try {
      await session.send(prompt);
      // Final response is rendered by turn.completed.
    } catch (error) {
      const message =
        error instanceof Error ? error.message : String(error);

      appendMessage(`ERROR\n${message}`);
      activity.content = "Task failed";
    } finally {
      busy = false;
      input.focus();
    }
  }

  input.on(
    InputRenderableEvents.ENTER,
    (value: string) => {
      void submit(value);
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
