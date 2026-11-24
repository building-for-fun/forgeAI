
import {
  BoxRenderable,
  MarkdownRenderable,
  RGBA,
  SyntaxStyle,
  ScrollBoxRenderable,
  TextRenderable,
  type CliRenderer,
} from "@opentui/core";

export type ToolState =
  | "running"
  | "success"
  | "error"
  | "rejected";

export type ToolRow = {
  update(status: ToolState): void;
};

const colors = {
  background: "#101a16",
  panel: "#23372d",
  foreground: "#d4dcc9",
  muted: "#84978b",
  accent: "#d98db1",
  highlight: "#c7d1a9",
  success: "#86c7a6",
  error: "#ec9c9c",
};

export type StreamingMessage = {
  append(text: string): void;
  finish(): void;
  remove(): void;
};

export class ConversationView {
  readonly scroll: ScrollBoxRenderable;

  private readonly blocks: BoxRenderable[] = [];
  private nextId = 0;

  constructor(private readonly renderer: CliRenderer) {
    this.scroll = new ScrollBoxRenderable(renderer, {
      id: "forge-conversation",
      width: "100%",
      flexGrow: 1,
      flexBasis: 0,
      minHeight: 0,
      scrollY: true,
      stickyScroll: true,
      stickyStart: "bottom",
      padding: 1,
    });
  }

  private createBlock(
    backgroundColor?: string
  ): BoxRenderable {
    const block = new BoxRenderable(this.renderer, {
      id: `forge-message-${++this.nextId}`,
      width: "100%",
      flexDirection: "column",
      gap: 1,
      padding: 1,
      marginBottom: 1,
      ...(backgroundColor
        ? { backgroundColor }
        : {}),
    });

    this.scroll.add(block);
    this.blocks.push(block);

    return block;
  }

  clear(): void {
    for (const block of this.blocks) {
      this.scroll.remove(block);
      block.destroyRecursively();
    }

    this.blocks.length = 0;
  }

  addUser(content: string): void {
    const block = this.createBlock(colors.panel);

    const row = new BoxRenderable(this.renderer, {
      width: "100%",
      flexDirection: "row",
      gap: 2,
    });

    // Accent stripe without a heavy surrounding border.
    row.add(
      new BoxRenderable(this.renderer, {
        width: 1,
        alignSelf: "stretch",
        backgroundColor: colors.accent,
      })
    );

    const textColumn = new BoxRenderable(this.renderer, {
      flexGrow: 1,
      flexBasis: 0,
      flexDirection: "column",
      gap: 1,
    });

    textColumn.add(
      new TextRenderable(this.renderer, {
        content,
        fg: colors.foreground,
        width: "100%",
        wrapMode: "word",
      })
    );

    textColumn.add(
      new TextRenderable(this.renderer, {
        content: "You",
        fg: colors.muted,
      })
    );

    row.add(textColumn);
    block.add(row);
  }

  private syntaxStyle?: SyntaxStyle;

  private markdownStyle(): SyntaxStyle {
    this.syntaxStyle ??= SyntaxStyle.fromStyles(
      {
        default: { fg: RGBA.fromHex(colors.foreground) },
        "markup.heading": {
          fg: RGBA.fromHex(colors.highlight),
          bold: true,
        },
        "markup.strong": { bold: true },
        "markup.italic": { italic: true },
        "markup.raw": { fg: RGBA.fromHex("#e7bd7a") },
        "markup.raw.block": { fg: RGBA.fromHex("#e7bd7a") },
        "markup.link.label": { fg: RGBA.fromHex(colors.accent) },
        "markup.link.url": { fg: RGBA.fromHex(colors.muted) },
      },
      this.renderer.nativeScene
    );
    return this.syntaxStyle;
  }

  streamAssistant(initial = ""): StreamingMessage {
    const block = this.createBlock();

    block.add(
      new TextRenderable(this.renderer, {
        content: "◆ Forge",
        fg: colors.highlight,
      })
    );

    const body = new MarkdownRenderable(this.renderer, {
      content: initial,
      syntaxStyle: this.markdownStyle(),
      streaming: true,
      fg: colors.foreground,
      width: "100%",
    });
    block.add(body);

    let text = initial;
    let removed = false;

    return {
      append: (chunk) => {
        text += chunk;
        body.content = text;
      },
      finish: () => {
        body.streaming = false;
      },
      remove: () => {
        if (removed) return;
        removed = true;
        this.scroll.remove(block);
        block.destroyRecursively();
        const i = this.blocks.indexOf(block);
        if (i >= 0) this.blocks.splice(i, 1);
      },
    };
  }

  addAssistant(content: string): void {
    this.streamAssistant(content).finish();
  }

  addNotice(content: string): void {
    const block = this.createBlock();

    block.add(
      new TextRenderable(this.renderer, {
        content,
        fg: colors.muted,
        width: "100%",
        wrapMode: "word",
      })
    );
  }

  addError(content: string): void {
    const block = this.createBlock();

    block.add(
      new TextRenderable(this.renderer, {
        content: `Error: ${content}`,
        fg: colors.error,
        width: "100%",
        wrapMode: "word",
      })
    );
  }

  addTool(name: string): ToolRow {
    const block = this.createBlock();

    const indicator = new TextRenderable(this.renderer, {
      content: "◇",
      fg: colors.accent,
      width: 2,
    });

    const description = new TextRenderable(this.renderer, {
      content: `${name} · running`,
      fg: colors.muted,
      flexGrow: 1,
    });

    const row = new BoxRenderable(this.renderer, {
      width: "100%",
      flexDirection: "row",
      gap: 1,
    });

    row.add(indicator);
    row.add(description);
    block.add(row);

    return {
      update(status) {
        const symbol =
          status === "success"
            ? "✓"
            : status === "running"
              ? "◇"
              : "✕";

        indicator.content = symbol;
        indicator.fg =
          status === "success"
            ? colors.success
            : status === "running"
              ? colors.accent
              : colors.error;

        description.content = `${name} · ${status}`;
      },
    };
  }
}
