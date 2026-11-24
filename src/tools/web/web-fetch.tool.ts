import { z } from "zod";

import { defineTool, failure, success } from "../types";
import { parseWebUrl, webFetchTool } from "./web-fetch";

export const webFetch = defineTool({
  name: "web_fetch",
  description:
    "Fetch a public web page (docs, READMEs, API references) and " +
    "return its text. Needs user approval. Private/local addresses " +
    "are blocked.",
  access: "write",

  schema: z.strictObject({
    url: z.string().url().max(2000).describe("http(s) URL to fetch"),
  }),

  // "Always allow" is scoped to one host.
  permissionKey: ({ url }) => {
    try {
      return `web_fetch: ${parseWebUrl(url).hostname}`;
    } catch {
      return "web_fetch: invalid";
    }
  },

  preview: ({ url }) => `Fetch URL:\n\n  ${url}`,

  async execute({ url }) {
    try {
      return success(await webFetchTool(url));
    } catch (error) {
      return failure(
        error instanceof Error ? error.message : String(error)
      );
    }
  },
});
