import { z } from "zod";

import { defineTool, success } from "../types";
import { setTodos } from "./store";

export const updateTodos = defineTool({
  name: "update_todos",

  description:
    "Track progress on multi-step work. Send the FULL checklist each " +
    "time (3-7 short items). Keep exactly one item in_progress; mark " +
    "items done as you finish them. The user sees this list live.",

  access: "read",

  schema: z.strictObject({
    todos: z
      .array(
        z.strictObject({
          text: z.string().min(1).max(120),
          status: z.enum(["pending", "in_progress", "done"]),
        })
      )
      .min(1)
      .max(10),
  }),

  async execute({ todos }) {
    setTodos(todos);

    const done = todos.filter((t) => t.status === "done").length;
    return success(`Checklist updated (${done}/${todos.length} done).`);
  },
});
