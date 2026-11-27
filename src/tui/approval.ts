import { theme } from "./theme";

import {
  BoxRenderable,
  TextareaRenderable,
  ScrollBoxRenderable,
  TextRenderable,
  type CliRenderer,
} from "@opentui/core";

import type {
  ApprovalDecision,
  ApprovalHandler,
  ApprovalRequest,
} from "../permissions/manager";

const DEFAULT_HINT =
  "[Y] Allow once    [A] Always allow in this project    [N] Reject    [Esc] Reject";

const EDIT_HINT = "[Enter] Review edited command    [Esc] Back";

const colors = { ...theme, warning: theme.warning };

export function lineColor(line: string): string {
  if (line.startsWith("+++") || line.startsWith("---")) return colors.muted;
  if (line.startsWith("@@")) return colors.highlight;
  if (line.startsWith("+")) return colors.success;
  if (line.startsWith("-")) return colors.error;
  return colors.foreground;
}

export class TuiApproval {
  readonly panel: BoxRenderable;
  readonly approve: ApprovalHandler;

  private readonly heading: TextRenderable;
  private readonly preview: BoxRenderable;
  private readonly editor: TextareaRenderable;
  private readonly renderer: CliRenderer;
  private editable: string | undefined;
  private editing = false;
  private readonly instructions: TextRenderable;

  private resolvePending: ((decision: ApprovalDecision) => void) | null =
    null;

  private readonly input: TextareaRenderable;

  constructor(
    renderer: CliRenderer,
    input: TextareaRenderable
  ) {
    this.input = input;
    this.renderer = renderer;

    this.panel = new BoxRenderable(renderer, {
      id: "forge-approval-panel",
      width: "100%",
      flexDirection: "column",
      backgroundColor: colors.panel,
      padding: 1,
      gap: 1,
      flexShrink: 0,
    });

    this.heading = new TextRenderable(renderer, {
      content: "",
      fg: colors.warning,
      width: "100%",
      wrapMode: "word",
    });

    const previewScroll = new ScrollBoxRenderable(renderer, {
      id: "forge-approval-preview",
      width: "100%",
      height: 10,
      scrollY: true,
      stickyScroll: false,
      backgroundColor: colors.background,
    });

    this.preview = new BoxRenderable(renderer, {
      width: "100%",
      flexDirection: "column",
    });

    previewScroll.add(this.preview);

    this.instructions = new TextRenderable(renderer, {
      content: DEFAULT_HINT,
      fg: colors.accent,
    });

    const warning = new TextRenderable(renderer, {
      content:
        "Review the complete preview before approving.",
      fg: colors.muted,
    });

    this.editor = new TextareaRenderable(renderer, {
      id: "forge-approval-editor",
      width: "100%",
      minHeight: 1,
      maxHeight: 6,
      wrapMode: "word",
      keyBindings: [
        { name: "return", action: "submit" },
        { name: "kpenter", action: "submit" },
      ],
      backgroundColor: colors.background,
      focusedBackgroundColor: colors.background,
      textColor: colors.foreground,
      cursorColor: colors.accent,
    });
    this.editor.visible = false;
    this.editor.onSubmit = () => this.submitEdit();

    this.panel.add(this.heading);
    this.panel.add(previewScroll);
    this.panel.add(this.editor);
    this.panel.add(this.instructions);
    this.panel.add(warning);

    this.panel.visible = false;

    this.approve = (request) => this.request(request);

    renderer.keyInput.on("keypress", (key) => {
      if (!this.pending) {
        return;
      }

      // Prevent the normal input and command picker
      // from processing approval keystrokes.
      const name = key.name.toLowerCase();

      // While editing, the textarea owns the keyboard except Esc.
      if (this.editing) {
        if (name === "escape" || name === "esc") {
          key.preventDefault();
          key.stopPropagation();
          this.stopEditing();
        }

        return;
      }

      key.preventDefault();
      key.stopPropagation();

      if (name === "e" && this.editable !== undefined) {
        this.startEditing();
      } else if (name === "y") {
        this.finish(true);
      } else if (name === "a") {
        this.finish("always");
      } else if (
        name === "n" ||
        name === "escape" ||
        name === "esc"
      ) {
        this.finish(false);
      }
    });
  }

  get pending(): boolean {
    return this.resolvePending !== null;
  }

  private request(
    request: ApprovalRequest
  ): Promise<ApprovalDecision> {
    // Fail closed if overlapping requests occur.
    if (this.pending) {
      return Promise.resolve(false);
    }

    this.heading.content =
      request.heading ?? `Permission required: ${request.tool}`;
    this.editable = request.editable;
    this.instructions.content =
      request.hint ??
      (this.editable !== undefined
        ? DEFAULT_HINT.replace("[N]", "[E] Edit    [N]")
        : DEFAULT_HINT);

    // Never truncate the change being approved.
    // The scrollbox keeps the entire preview available.
    this.setPreview(request.preview || "(No preview provided)");

    this.panel.visible = true;
    this.input.blur();

    return new Promise<ApprovalDecision>((resolve) => {
      this.resolvePending = resolve;
    });
  }

  private finish(approved: ApprovalDecision): void {
    const resolve = this.resolvePending;

    if (!resolve) {
      return;
    }

    this.resolvePending = null;
    this.panel.visible = false;
    this.heading.content = "";
    this.setPreview("");
    this.editing = false;
    this.editor.visible = false;
    this.editable = undefined;

    this.input.focus();

    resolve(approved);
  }

  // One text line per row so added/removed diff lines can be colored.
  private setPreview(text: string): void {
    for (const child of [...this.preview.getChildren()]) {
      this.preview.remove(child);
      child.destroyRecursively();
    }

    if (!text) return;

    for (const line of text.split("\n")) {
      this.preview.add(
        new TextRenderable(this.renderer, {
          content: line || " ",
          width: "100%",
          fg: lineColor(line),
          wrapMode: "word",
        })
      );
    }
  }

  private startEditing(): void {
    this.editing = true;
    this.editor.setText(this.editable ?? "");
    this.editor.visible = true;
    this.instructions.content = EDIT_HINT;
    this.editor.focus();
    this.editor.gotoBufferEnd();
  }

  private stopEditing(): void {
    this.editing = false;
    this.editor.visible = false;
    this.editor.blur();
    this.instructions.content = DEFAULT_HINT.replace("[N]", "[E] Edit    [N]");
  }

  private submitEdit(): void {
    const text = this.editor.plainText.trim();

    if (!this.editing || !text) {
      return;
    }

    this.editing = false;
    this.editor.blur();
    this.finish({ edit: text });
  }

  cancel(): void {
    this.finish(false);
  }
}
