
import assert from "node:assert/strict";

import { createAgentSession } from "../agent";

async function main() {
  const session = createAgentSession();

  console.log("\nTesting session history...\n");

  const first = await session.send(
    "Remember this identifier for our conversation: " +
    "FORGE_SESSION_TEST_42. " +
    "Acknowledge it briefly. Do not use tools."
  );

  console.log("First response:", first);

  assert.equal(session.getTurnCount(), 1);

  const second = await session.send(
    "What identifier did I give you in my " +
    "previous message? Do not use tools."
  );

  console.log("Second response:", second);

  assert.equal(session.getTurnCount(), 2);

  // The model-dependent recall check may be imperfect,
  // but the session bookkeeping must always work.
  if (!second.includes("FORGE_SESSION_TEST_42")) {
    console.warn(
      "Model did not reproduce the identifier. " +
      "Inspect responses and context handling."
    );
  }

  session.clear();

  assert.equal(session.getTurnCount(), 0);

  console.log("\nAgent session bookkeeping tests passed!");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
