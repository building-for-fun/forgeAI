
import assert from "node:assert/strict";

import {
  selectContext,
  type Message,
} from "../session/context";

const systemPrompt = "You are Forge.";

function makeTurn(id: number): Message[] {
  return [
    {
      role: "user",
      content: `Question ${id}: ${"x".repeat(200)}`,
    },
    {
      role: "assistant",
      content: `Answer ${id}: ${"y".repeat(200)}`,
    },
  ];
}

function main(): void {
  const history = [
    makeTurn(1),
    makeTurn(2),
    makeTurn(3),
  ];

  const snapshot = JSON.stringify(history);

  const activeTurn: Message[] = [
    {
      role: "user",
      content: "What was the most recent answer?",
    },
  ];

  // Deliberately small enough to prune old turns.
  const result = selectContext({
    systemPrompt,
    completedTurns: history,
    activeTurn,
    tools: [],
    maxChars: 1_100,
  });

  assert.equal(result.stats.completedTurns, 3);
  assert.ok(result.stats.retainedTurns < 3);
  assert.ok(result.stats.retainedTurns > 0);

  assert.equal(
    result.stats.omittedTurns,
    3 - result.stats.retainedTurns
  );

  // Context selection must not modify stored history.
  assert.equal(JSON.stringify(history), snapshot);
  assert.equal(history.length, 3);

  const serialized = JSON.stringify(result.messages);

  // Newest turn retained.
  assert.ok(serialized.includes("Question 3"));

  // Oldest turn omitted.
  assert.ok(!serialized.includes("Question 1"));

  // Current prompt always included.
  assert.ok(
    serialized.includes("most recent answer")
  );

  // No retained context should exceed its budget.
  assert.ok(
    result.stats.estimatedContextChars <= 1_100
  );

  // Test that complete tool-call exchanges stay together.
  const toolTurn: Message[] = [
    { role: "user", content: "Check Git status" },
    {
      role: "assistant",
      content: null,
      tool_calls: [
        {
          id: "call_test",
          type: "function",
          function: {
            name: "git_status",
            arguments: "{}",
          },
        },
      ],
    },
    {
      role: "tool",
      tool_call_id: "call_test",
      content: '{"status":"success","message":"clean"}',
    },
    {
      role: "assistant",
      content: "The repository is clean.",
    },
  ];

  const toolContext = selectContext({
    systemPrompt,
    completedTurns: [toolTurn],
    activeTurn: [
      { role: "user", content: "What happened?" },
    ],
    tools: [],
    maxChars: 2_000,
  });

  assert.equal(toolContext.stats.retainedTurns, 1);

  const messages = toolContext.messages;

  assert.ok(
    messages.some(
      (message) =>
        message.role === "assistant" &&
        "tool_calls" in message &&
        !!message.tool_calls?.length
    )
  );

  assert.ok(
    messages.some((message) => message.role === "tool")
  );

  // Oversized active requests fail rather than
  // silently discarding user input.
  assert.throws(
    () =>
      selectContext({
        systemPrompt,
        completedTurns: [],
        activeTurn: [
          {
            role: "user",
            content: "z".repeat(5_000),
          },
        ],
        tools: [],
        maxChars: 1_000,
      }),
    /exceeds context budget/
  );

  console.log("\nAll session context tests passed!");
}

main();
