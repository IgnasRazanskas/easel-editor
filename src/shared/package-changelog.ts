import { compareVersions, isVersionName } from './packages';

/** The file at the top of a package that tells what is new in each of its versions. */
export const CHANGELOG_FILE = 'CHANGELOG.md';
/** A larger file is not read. */
export const MAX_CHANGELOG_BYTES = 500_000;

/** Enough for the versions that a user may want to know of. */
const MAX_RELEASES = 100;
const MAX_NOTES_LENGTH = 20_000;

/** What is new in a version of a package. */
export interface VersionNotes {
  /** As the changelog has it, which can be without the `v` of the tag. */
  version: string;
  /** As Markdown. */
  notes: string;
}

const FENCE = /^ {0,3}(?:```|~~~)/;
/** Such as `## 1.2.0`, `## v1.2.0 - 2026-12-24` or `## [1.2.0](https://…)`. */
const VERSION_HEADING = /^#{1,3}\s+(?:(?:version|release)\s+)?\[?(v?\d+\.\d[\w.+-]*)/i;
const UNRELEASED_HEADING = /^#{1,3}\s+\[?unreleased\b/i;
/** Where the links of headings go, which some changelogs have at the end. */
const LINK_TARGET = /^\[[^\]]+\]:\s/;

/** Reads a changelog that has a heading for each version. The newest version is the first. */
export function readChangelog(text: string): VersionNotes[] {
  const found: { version: string; lines: string[] }[] = [];
  let current: string[] | null = null;
  let isCode = false;
  for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    if (FENCE.test(line)) isCode = !isCode;
    const version = isCode ? undefined : VERSION_HEADING.exec(line)?.[1];
    if (version !== undefined && isVersionName(version)) {
      current = [];
      found.push({ version, lines: current });
    } else if (!isCode && UNRELEASED_HEADING.test(line)) current = null;
    else if (isCode || !LINK_TARGET.test(line)) current?.push(line);
  }
  return found
    .sort((a, b) => compareVersions(b.version, a.version))
    .slice(0, MAX_RELEASES)
    .map(({ version, lines }) => ({
      version,
      notes: lines.join('\n').trim().slice(0, MAX_NOTES_LENGTH),
    }));
}

/** What a changelog says about a version, which can have another way to write the same number. */
export function notesOf(changelog: readonly VersionNotes[], version: string): string {
  return changelog.find((entry) => compareVersions(entry.version, version) === 0)?.notes ?? '';
}
