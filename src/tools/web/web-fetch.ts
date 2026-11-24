import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

const MAX_BYTES = 512 * 1024;
const MAX_CHARS = 6000;
const TIMEOUT_MS = 15_000;

export function isPrivateAddress(address: string): boolean {
  const v = address.toLowerCase();

  if (isIP(v) === 6) {
    if (v.startsWith("::ffff:")) {
      return isPrivateAddress(v.slice(7));
    }
    return (
      v === "::1" ||
      v === "::" ||
      v.startsWith("fc") ||
      v.startsWith("fd") ||
      v.startsWith("fe80")
    );
  }

  const p = v.split(".").map(Number);

  return (
    p[0] === 10 ||
    p[0] === 127 ||
    p[0] === 0 ||
    (p[0] === 169 && p[1] === 254) ||
    (p[0] === 172 && p[1] >= 16 && p[1] <= 31) ||
    (p[0] === 192 && p[1] === 168) ||
    (p[0] === 100 && p[1] >= 64 && p[1] <= 127)
  );
}

export function parseWebUrl(raw: string): URL {
  const url = new URL(raw);

  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("Only http(s) URLs are allowed");
  }

  if (url.username || url.password) {
    throw new Error("URLs with credentials are not allowed");
  }

  return url;
}

async function assertPublicHost(url: URL): Promise<void> {
  const host = url.hostname.replace(/^\[|\]$/g, "");

  if (host === "localhost" || host.endsWith(".localhost")) {
    throw new Error("Local addresses are not allowed");
  }

  const addresses = isIP(host)
    ? [{ address: host }]
    : await lookup(host, { all: true });

  if (addresses.some((a) => isPrivateAddress(a.address))) {
    throw new Error("Private network addresses are not allowed");
  }
}

export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<\/(p|div|li|h[1-6]|tr|br|section|article)>|<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n\n")
    .trim();
}

export async function webFetchTool(raw: string): Promise<string> {
  let url = parseWebUrl(raw);

  // Follow redirects manually so every hop is re-validated.
  for (let hop = 0; hop < 4; hop++) {
    await assertPublicHost(url);

    const response = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { "user-agent": "forge-agent/0.1" },
    });

    const location = response.headers.get("location");

    if (response.status >= 300 && response.status < 400 && location) {
      url = parseWebUrl(new URL(location, url).toString());
      continue;
    }

    if (!response.ok) {
      throw new Error(`HTTP ${response.status} ${response.statusText}`);
    }

    const reader = response.body?.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;

    while (reader) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      chunks.push(value);
      if (size >= MAX_BYTES) {
        await reader.cancel();
        break;
      }
    }

    const body = Buffer.concat(chunks).toString("utf8");
    const type = response.headers.get("content-type") ?? "";
    const text = /html/i.test(type) ? htmlToText(body) : body;

    const clipped =
      text.length > MAX_CHARS
        ? `${text.slice(0, MAX_CHARS)}\n…[truncated, ${text.length} chars total]`
        : text;

    return `URL: ${url}\n\n${clipped}`;
  }

  throw new Error("Too many redirects");
}
