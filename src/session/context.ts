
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

function summarizeTurn(turn: readonly Message[]): string {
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
    activeTurn,
    tools,
    maxChars,
  } = options;

  const systemMessage: Message = {
    role: "system",
    content: systemPrompt,
  };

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
