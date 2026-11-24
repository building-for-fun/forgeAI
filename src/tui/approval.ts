
import {
  BoxRenderable,
  InputRenderable,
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

const colors = {
  panel: "#23372d",
  background: "#101a16",
  foreground: "#d4dcc9",
  muted: "#84978b",
  accent: "#d98db1",
  warning: "#e7bd7a",
};

export class TuiApproval {
  readonly panel: BoxRenderable;
  readonly approve: ApprovalHandler;

  private readonly heading: TextRenderable;
  private readonly preview: TextRenderable;
  private readonly instructions: TextRenderable;

  private resolvePending: ((decision: ApprovalDecision) => void) | null =
    null;

  private readonly input: InputRenderable;

  constructor(
    renderer: CliRenderer,
    input: InputRenderable
  ) {
    this.input = input;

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

    this.preview = new TextRenderable(renderer, {
      content: "",
      width: "100%",
      fg: colors.foreground,
      wrapMode: "word",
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

    this.panel.add(this.heading);
    this.panel.add(previewScroll);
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
      key.preventDefault();
      key.stopPropagation();

      const name = key.name.toLowerCase();

      if (name === "y") {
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
    this.instructions.content = request.hint ?? DEFAULT_HINT;

    // Never truncate the change being approved.
    // The scrollbox keeps the entire preview available.
    this.preview.content =
      request.preview || "(No preview provided)";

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
    this.preview.content = "";

    this.input.focus();

    resolve(approved);
  }

  cancel(): void {
    this.finish(false);
  }
}
