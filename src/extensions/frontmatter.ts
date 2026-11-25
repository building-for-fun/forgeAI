export type Frontmatter = {
  data: Record<string, string | string[]>;
  body: string;
};

/**
 * Minimal YAML-frontmatter parser: `key: value`, inline lists
 * (`tools: a, b` / `[a, b]`) and `- item` block lists.
 */
export function parseFrontmatter(text: string): Frontmatter {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);

  if (!match) {
    return { data: {}, body: text.trim() };
  }

  const data: Record<string, string | string[]> = {};
  let listKey: string | null = null;

  const lines = match[1].split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const item = /^\s+-\s+(.*)$/.exec(line);

    if (item && listKey) {
      (data[listKey] as string[]).push(unquote(item[1]));
      continue;
    }

    const pair = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);

    if (!pair) {
      continue;
    }

    const [, key, raw] = pair;
    const value = raw.trim();

    // YAML block scalars (`key: >` / `key: |`): indented lines follow.
    const block = /^([>|])[+-]?$/.exec(value);

    if (block) {
      const text: string[] = [];

      while (i + 1 < lines.length && /^(\s|$)/.test(lines[i + 1])) {
        text.push(lines[++i].trim());
      }

      listKey = null;
      data[key] = text.filter(Boolean).join(block[1] === ">" ? " " : "\n");
    } else if (value === "") {
      data[key] = [];
      listKey = key;
    } else {
      listKey = null;
      data[key] = value.startsWith("[")
        ? value
            .replace(/^\[|\]$/g, "")
            .split(",")
            .map((v) => unquote(v.trim()))
            .filter(Boolean)
        : unquote(value);
    }
  }

  return { data, body: match[2].trim() };
}

function unquote(value: string): string {
  return value.replace(/^(["'])(.*)\1$/, "$2");
}

export function asList(value: string | string[] | undefined): string[] {
  if (!value) return [];
  return Array.isArray(value)
    ? value
    : value.split(",").map((v) => v.trim()).filter(Boolean);
}

export function asString(value: string | string[] | undefined): string {
  return Array.isArray(value) ? value.join(", ") : (value ?? "");
}
