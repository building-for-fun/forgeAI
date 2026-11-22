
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

  const messages: Message[] = [
    systemMessage,
    ...retained.flat(),
    ...activeTurn,
  ];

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
