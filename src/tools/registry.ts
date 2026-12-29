
import type OpenAI from "openai";

import { runHooks } from "../hooks";
import { changeLog } from "../session/changes";
import { audit } from "../security/audit";
import { subjectOf } from "../permissions/rules";
import {
  PermissionManager,
  type ApprovalHandler,
  type WritePolicy,
} from "../permissions/manager";

import {
  failure,
  rejected,
  type ForgeTool,
  type ToolResult,
} from "./types";

export class ToolRegistry {
  private readonly tools = new Map<string, ForgeTool>();

  constructor(
    private readonly permissions = new PermissionManager()
  ) {}

  /**
   * Register a tool with the registry.
   */
  register(tool: ForgeTool): void {
    if (this.tools.has(tool.name)) {
      throw new Error(`Tool already registered: ${tool.name}`);
    }

    if (
      tool.definition.type !== "function" ||
      tool.definition.function.name !== tool.name
    ) {
      throw new Error(`Invalid tool definition: ${tool.name}`);
    }

    // Write tools must provide either:
    // - preview(): a preview generated from arguments
    // - prepare(): a prepared operation with preview + apply
    if (
      tool.access === "write" &&
      !tool.preview &&
      !tool.prepare
    ) {
      throw new Error(
        `Write tool requires preview or prepare: ${tool.name}`
      );
    }

    this.tools.set(tool.name, tool);
  }

  /** True when the named tool never modifies anything. */
  isReadOnly(name: string): boolean {
    return this.tools.get(name)?.access === "read";
  }

  isTrusted(): boolean {
    return this.permissions.isTrusted();
  }

  setYolo(enabled: boolean): void {
    this.permissions.setYolo(enabled);
  }

  isYolo(): boolean {
    return this.permissions.isYolo();
  }

  getGrants(): string[] {
    return this.permissions.getGrants();
  }

  clearGrants(): void {
    this.permissions.clearGrants();
  }

  setWritePolicy(policy?: WritePolicy): void { this.permissions.setWritePolicy(policy); }

  setApprovalHandler(handler: ApprovalHandler): void {
    this.permissions.setApprovalHandler(handler);
  }
  /**
   * Return OpenAI-compatible tool definitions.
   */
  getDefinitions(): OpenAI.Chat.ChatCompletionTool[] {
    return Array.from(this.tools.values()).map(
      (tool) => tool.definition
    );
  }

  // Prepared operations must not modify anything; they only build a preview.
  private prepareCall(tool: ForgeTool, args: unknown) {
    return tool.access === "write" && tool.prepare
      ? tool.prepare(args)
      : Promise.resolve(null);
  }

  /**
   * Return all registered tool names.
   */
  getNames(): string[] {
    return Array.from(this.tools.keys());
  }

  /**
   * Execute a registered tool.
   *
   * Execution pipeline:
   *
   * 1. Resolve tool
   * 2. Parse JSON arguments
   * 3. Validate arguments
   * 4. Prepare write operation (if supported)
   * 5. Enforce permissions
   * 6. Execute approved operation
   * 7. Return structured result
   */
  async execute(
    name: string,
    argsJSON: string
  ): Promise<ToolResult> {
    const tool = this.tools.get(name);

    if (!tool) {
      return failure(
        `Unknown tool: ${name}. Available tools: ${this.getNames().join(", ")}`
      );
    }

    try {
      // 1. Parse arguments received from the LLM.
      let args: unknown;

      try {
        args = JSON.parse(argsJSON);
      } catch {
        console.log(`[Forge] ${name}: malformed JSON arguments`);
        return failure(
          `Arguments for ${name} were not valid JSON. Retry the call ` +
            "with one complete JSON object matching the tool schema."
        );
      }

      // 2. Validate with the tool's Zod schema.
      const validationError = tool.validate(args);

      if (validationError) {
        console.log(`[Forge] ${name}: invalid arguments`);
        return validationError;
      }

      // A PreToolUse hook can veto the call (exit code 2).
      const gate = await runHooks("PreToolUse", { tool: name, args });

      if (gate.blocked) {
        console.log(`[Forge] ${name}: blocked by hook`);
        return rejected(`Blocked by hook: ${gate.blocked}`);
      }

      // 3. Prepare write operations before approval.
      //
      // Prepared operations must not modify files.
      // They should only inspect state, capture snapshots,
      // and generate an accurate preview.
      let prepared = await this.prepareCall(tool, args);

      let auth = await this.permissions.authorizeDetailed(
        tool,
        args,
        prepared?.preview
      );

      // The user may rewrite the proposed call; the new version is
      // re-validated, re-checked against the rules and shown again.
      for (let edits = 0; auth.edited !== undefined && edits < 3; edits++) {
        const next = tool.editable?.withText(args, auth.edited);
        const invalid = tool.validate(next);

        if (invalid) {
          return rejected(
            `The edited call is invalid: ${invalid.message}. Nothing ran.`
          );
        }

        args = next;
        console.log(`[Forge] ${name}: edited by user`);

        const recheck = await runHooks("PreToolUse", { tool: name, args });

        if (recheck.blocked) {
          return rejected(`Blocked by hook: ${recheck.blocked}`);
        }

        prepared = await this.prepareCall(tool, args);
        auth = await this.permissions.authorizeDetailed(
          tool,
          args,
          prepared?.preview
        );
      }

      if (auth.edited !== undefined) {
        return rejected("Too many edits; nothing ran.");
      }

      const subject = subjectOf(name, args, process.cwd());
      const target = subject.argv ? subject.target : subject.target || name;

      if (!auth.allowed) {
        console.log(`[Forge] ${name}: rejected`);

        if (tool.access === "write") {
          audit({ tool: name, target, decision: "denied", via: auth.via, rule: auth.rule });
        }

        return rejected(
          auth.via === "rule-deny"
            ? `Blocked by permission rule (${auth.rule}). Do not retry this; ` +
                "choose a different approach or ask the user."
            : `Permission denied for tool: ${name}`
        );
      }

      // 5. Execute only after authorization.
      console.log(`[Forge] Executing: ${name}`);
      const startedAt = Date.now();

      const affected = tool.affectedPath?.(args);
      const snapshot = affected ? changeLog.begin(affected) : null;

      let result = prepared
        ? await prepared.apply()
        : await tool.run(args);

      if (snapshot && result.status === "success") {
        changeLog.commit(snapshot);
      }

      console.log(`[Forge] ${name}: ${result.status}`);

      if (tool.access === "write") {
        audit({
          tool: name,
          target,
          decision: "allowed",
          via: auth.via,
          rule: auth.rule,
          status: result.status,
          durationMs: Date.now() - startedAt,
        });
      }

      // PostToolUse hooks (formatters, linters) can add feedback.
      const after = await runHooks("PostToolUse", {
        tool: name,
        args,
        status: result.status,
        message: result.message,
      });
      const feedback = [after.blocked, after.output].filter(Boolean).join("\n");

      if (feedback) {
        result = { ...result, message: `${result.message}\n[hook] ${feedback}` };
      }

      return result;
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : String(error);

      console.error(
        `[Forge] ${name} failed: ${message}`
      );

      return failure(message);
    }
  }
}
