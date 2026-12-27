import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { extractReleaseNotes } from "../release-notes";

const fixture = [
  "# Changelog", "## [Unreleased]", "- Future features",
  "## [1.2.0] — Current", "", "### Added", "- Current feature",
  "\x60\x60\x60md", "## [9.9.9]", "Example only", "\x60\x60\x60",
  "## [1.1.0] — Previous", "- Previous feature",
  "## Release cadence", "- Policy",
].join("\r\n");
const current = extractReleaseNotes(fixture, "1.2.0");
assert.match(current, /Current feature/);
assert.match(current, /## \[9\.9\.9\]/);
assert.doesNotMatch(current, /Future features|Previous feature|Release cadence/);
assert.doesNotMatch(current, /\r/);
assert.throws(() => extractReleaseNotes(fixture, "9.9.9"), /exactly one/);
assert.throws(() => extractReleaseNotes(fixture, "v1.2.0"), /stable package version/);
assert.throws(() => extractReleaseNotes(fixture + "\n## [1.2.0]\nDuplicate", "1.2.0"), /exactly one/);
assert.throws(() => extractReleaseNotes("## [1.2.0]\n\n## [1.1.0]\nOld", "1.2.0"), /Empty release notes/);
assert.throws(() => extractReleaseNotes("## [1.2.0]\n~~~md\nUnclosed", "1.2.0"), /Unclosed/);
const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));
const changelog = readFileSync(new URL("../../CHANGELOG.md", import.meta.url), "utf8");
assert.ok(extractReleaseNotes(changelog, pkg.version).length > 0);
console.log("release-notes: ok");
