
import assert from "node:assert/strict";

import {
  findCommands,
  SLASH_COMMANDS,
} from "../tui/commands";

assert.deepEqual(
  findCommands("/st").map((command) => command.name),
  ["/status"]
);

assert.deepEqual(
  findCommands("/").map((command) => command.name),
  SLASH_COMMANDS.map((command) => command.name)
);

assert.deepEqual(findCommands("hello"), []);
assert.deepEqual(findCommands("/unknown"), []);

assert.deepEqual(
  findCommands("/TO").map((command) => command.name),
  ["/tools"]
);

console.log("All TUI command tests passed!");
