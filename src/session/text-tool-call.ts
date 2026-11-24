export type TextToolCall = {
  name: string;
  arguments: string;
};

function tryParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/**
 * Small models sometimes print a tool call as plain text instead of
 * using the tool-call channel, e.g. {"name":"read_file","arguments":{...}}
 * (optionally in a ```json fence or <tool_call> tags). Recover it when
 * the whole message is exactly one call to a known tool.
 */
export function extractTextToolCall(
  content: string,
  toolNames: readonly string[]
): TextToolCall | null {
  const stripped = content
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .replace(/^<tool_call>\s*/i, "")
    .replace(/\s*<\/tool_call>$/i, "")
    .trim();

  if (!stripped.startsWith("{")) {
    return null;
  }

  const parsed = tryParse(stripped) as
    | { name?: unknown; arguments?: unknown; parameters?: unknown }
    | undefined;

  if (!parsed || typeof parsed.name !== "string") {
    return null;
  }

  if (!toolNames.includes(parsed.name)) {
    return null;
  }

  const args = parsed.arguments ?? parsed.parameters ?? {};

  return {
    name: parsed.name,
    arguments: typeof args === "string" ? args : JSON.stringify(args),
  };
}
