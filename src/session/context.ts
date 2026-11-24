
import type OpenAI from "openai";

export type Message =
  OpenAI.Chat.ChatCompletionMessageParam;

export type ToolDefinition =
  OpenAI.Chat.ChatCompletionTool;

export type ContextStats = {
  completedTurns: number;
  retainedTurns: number;
  omittedTurns: number;
  estimatedContextChars: number;
  contextBudgetChars: number;
};

export type ContextSelection = {
  messages: Message[];
  stats: ContextStats;
};

export function estimateContextChars(
  messages: Message[],
  tools: ToolDefinition[]
): number {
  return JSON.stringify({ messages, tools }).length;
}

function clip(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();

  return flat.length > max ? flat.slice(0, max) + "…" : flat;
}

export function summarizeTurn(turn: readonly Message[]): string {
  const user = turn.find((m) => m.role === "user");
  const assistant = [...turn]
    .reverse()
    .find((m) => m.role === "assistant" && m.content);

  const text = (m: Message | undefined): string =>
    m && typeof m.content === "string" ? m.content : "";

  const tools = turn
    .flatMap((m) =>
      m.role === "assistant" && m.tool_calls
        ? m.tool_calls.flatMap((c) =>
            c.type === "function" ? [c.function.name] : []
          )
        : []
    )
    .join(",");

  return (
    `- User: ${clip(text(user), 120)}` +
    (tools ? ` [tools: ${tools}]` : "") +
    ` → Forge: ${clip(text(assistant), 160)}`
  );
}

const TRIMMED_TOOL_CHARS = [300, 80];

function compactActiveTurn(
  turn: readonly Message[],
  size: (turn: readonly Message[]) => number,
  maxChars: number
): readonly Message[] {
  if (size(turn) <= maxChars) {
    return turn;
  }

  const compacted = [...turn];

  // Second pass trims harder if the first was not enough.
  for (const limit of TRIMMED_TOOL_CHARS) {
    for (let i = 0; i < compacted.length; i++) {
      const message = compacted[i];

      if (
        message.role !== "tool" ||
        typeof message.content !== "string" ||
        message.content.length <= limit + 200
      ) {
        continue;
      }

      compacted[i] = {
        ...message,
        content: JSON.stringify({
          status: "success",
          message:
            message.content.slice(0, limit) +
            "\n[older tool output trimmed to save context; " +
            "re-read the file if needed]",
        }),
      };

      if (size(compacted) <= maxChars) {
        return compacted;
      }
    }
  }

  // Tool-call arguments (e.g. the full text of a created file) are
  // often the largest items once the tool has already run.
  for (let i = 0; i < compacted.length; i++) {
    const message = compacted[i];

    if (message.role !== "assistant" || !message.tool_calls) {
      continue;
    }

    compacted[i] = {
      ...message,
      tool_calls: message.tool_calls.map((call) =>
        call.type === "function"
          ? {
              ...call,
              function: {
                ...call.function,
                arguments: shrinkArguments(call.function.arguments),
              },
            }
          : call
      ),
    };

    if (size(compacted) <= maxChars) {
      return compacted;
    }
  }

  // Drop the oldest tool exchanges (assistant call + its results)
  // behind a note, always keeping the opening prompt and the latest
  // two exchanges.
  while (size(compacted) > maxChars) {
    const start = compacted.findIndex(
      (m, i) => i > 0 && m.role === "assistant" && !!m.tool_calls
    );
    if (start < 0) break;

    let end = start + 1;
    while (end < compacted.length && compacted[end].role === "tool") {
      end++;
    }

    const remaining = compacted
      .slice(end)
      .filter((m) => m.role === "assistant" && m.tool_calls).length;
    if (remaining < 2) break;

    const previous = compacted[start - 1];
    const hasNote =
      previous?.role === "user" &&
      previous.content === DROPPED_NOTE;

    compacted.splice(
      start,
      end - start,
      ...(hasNote ? [] : [{ role: "user" as const, content: DROPPED_NOTE }])
    );
  }

  // Last resort: a very long opening prompt (such as /init's
  // pre-gathered repo facts) has already been acted on.
  const first = compacted[0];

  if (
    first?.role === "user" &&
    typeof first.content === "string" &&
    first.content.length > MAX_OLD_PROMPT_CHARS
  ) {
    compacted[0] = {
      ...first,
      content:
        first.content.slice(0, MAX_OLD_PROMPT_CHARS) +
        "\n[prompt trimmed to save context]",
    };
  }

  return compacted;
}

const DROPPED_NOTE =
  "[Earlier tool steps were dropped to save context.]";
const MAX_OLD_PROMPT_CHARS = 1500;
const MAX_ARG_CHARS = 200;

function shrinkArguments(raw: string): string {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;

    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === "string" && value.length > MAX_ARG_CHARS) {
        parsed[key] =
          value.slice(0, MAX_ARG_CHARS) + "…[omitted to save context]";
      }
    }

    return JSON.stringify(parsed);
  } catch {
    return raw.length > MAX_ARG_CHARS
      ? JSON.stringify({ note: "arguments omitted to save context" })
      : raw;
  }
}

export function selectContext(options: {
  systemPrompt: string;
  completedTurns: readonly Message[][];
  activeTurn: readonly Message[];
  tools: ToolDefinition[];
  maxChars: number;
}): ContextSelection {
  const {
    systemPrompt,
    completedTurns,
    tools,
    maxChars,
  } = options;

  let activeTurn = options.activeTurn;

  const systemMessage: Message = {
    role: "system",
    content: systemPrompt,
  };

  // Long exploration can push the active turn past the budget.
  // Trim the oldest tool results first instead of failing.
  activeTurn = compactActiveTurn(
    activeTurn,
    (turn) =>
      estimateContextChars(
        [{ role: "system", content: systemPrompt }, ...turn],
        tools
      ),
    maxChars
  );

  const requiredMessages: Message[] = [
    systemMessage,
    ...activeTurn,
  ];

  const requiredSize = estimateContextChars(
    requiredMessages,
    tools
  );

  if (requiredSize > maxChars) {
    throw new Error(
      `Active request exceeds context budget ` +
      `(${requiredSize}/${maxChars} characters). ` +
      `Reduce the prompt or tool output.`
    );
  }

  // Select a contiguous suffix of completed turns.
  // Never split a turn or modify the original history.
  const retained: Message[][] = [];

  for (let i = completedTurns.length - 1; i >= 0; i--) {
    const candidate = [
      completedTurns[i],
      ...retained,
    ];

    const messages: Message[] = [
      systemMessage,
      ...candidate.flat(),
      ...activeTurn,
    ];

    if (
      estimateContextChars(messages, tools) > maxChars
    ) {
      break;
    }

    retained.unshift(completedTurns[i]);
  }

  let messages: Message[] = [
    systemMessage,
    ...retained.flat(),
    ...activeTurn,
  ];

  // Keep a condensed trace of dropped turns so the model
  // still knows what was discussed earlier.
  const omitted = completedTurns.slice(
    0,
    completedTurns.length - retained.length
  );

  const lines = omitted.map(summarizeTurn);

  while (lines.length > 0) {
    const summary: Message = {
      role: "system",
      content:
        "Earlier conversation (condensed; ask the user or " +
        "re-inspect files if details matter):\n" +
        lines.join("\n"),
    };

    const candidate: Message[] = [
      systemMessage,
      summary,
      ...retained.flat(),
      ...activeTurn,
    ];

    if (estimateContextChars(candidate, tools) <= maxChars) {
      messages = candidate;
      break;
    }

    // Drop the oldest line first.
    lines.shift();
  }

  return {
    messages,
    stats: {
      completedTurns: completedTurns.length,
      retainedTurns: retained.length,
      omittedTurns:
        completedTurns.length - retained.length,
      estimatedContextChars:
        estimateContextChars(messages, tools),
      contextBudgetChars: maxChars,
    },
  };
}
