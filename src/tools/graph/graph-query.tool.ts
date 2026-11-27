import { z } from "zod";
import { runGraph } from "../../graph";
import { defineTool, failure, success } from "../types";

export const graphQuery = defineTool({
  name: "graph_query",
  description:
    "Query the project's graphify knowledge graph (graphify-out/graph.json): how parts of the code, docs and configs relate. 'query' answers a question, 'explain' describes one node and its neighbors, 'path' finds the shortest connection between two nodes. Results cite file and line.",
  access: "read",

  schema: z.strictObject({
    action: z
      .enum(["query", "explain", "path"])
      .describe("query = question about the codebase; explain = one node; path = link between two nodes."),
    target: z
      .string()
      .min(1)
      .describe("The question (query), node name such as PermissionManager (explain), or start node (path)."),
    to: z.string().min(1).optional().describe("End node, only for action 'path'."),
    budget: z
      .number()
      .int()
      .min(200)
      .max(3000)
      .optional()
      .describe("Max tokens of answer for 'query'. Default 800."),
  }),

  async execute({ action, target, to, budget }) {
    console.log(`[Forge] Graph ${action}: ${target}`);

    try {
      return success(await runGraph(process.cwd(), action, target, { to, budget }));
    } catch (error) {
      return failure(error instanceof Error ? error.message : String(error));
    }
  },
});
