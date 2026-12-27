import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Return exactly one stable release section. Ignore apparent headings within
 * fenced examples; fail closed for missing, duplicate or empty version notes.
 */
export function extractReleaseNotes(changelog: string, version: string): string {
  if (!/^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/.test(version)) {
    throw new Error("Expected a stable package version (MAJOR.MINOR.PATCH)");
  }
  const lines = changelog.replace(/\r\n/g, "\n").split("\n");
  const sections: { start: number; title: string }[] = [];
  let fence: string | undefined;
  for (const [i, line] of lines.entries()) {
    const marker = /^[ \t]{0,3}(\x60{3,}|~{3,})(.*)$/.exec(line);
    if (marker) {
      if (!fence) fence = marker[1];
      else if (marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) fence = undefined;
      continue;
    }
    if (fence) continue;
    const heading = /^##[ \t]+(.+)$/.exec(line);
    if (heading) sections.push({ start: i, title: heading[1] });
  }
  if (fence) throw new Error("Unclosed code fence in CHANGELOG.md");
  const label = "[" + version + "]";
  const matches = sections.filter(section =>
    section.title === label || section.title.startsWith(label + " ") || section.title.startsWith(label + "\t"));
  if (matches.length !== 1) throw new Error("Expected exactly one CHANGELOG.md section for " + version);
  const section = matches[0];
  const end = sections[sections.indexOf(section) + 1]?.start ?? lines.length;
  if (!lines.slice(section.start + 1, end).join("\n").trim()) throw new Error("Empty release notes for " + version);
  return lines.slice(section.start, end).join("\n").trimEnd() + "\n";
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const [changelog, version, output] = process.argv.slice(2);
  if (!changelog || !version || !output) {
    console.error("Usage: release-notes <CHANGELOG.md> <version> <output.md>");
    process.exitCode = 2;
  } else {
    try {
      writeFileSync(output, extractReleaseNotes(readFileSync(changelog, "utf8"), version), "utf8");
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    }
  }
}
