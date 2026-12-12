import { RELEASES_PAGE_URL, REPO_URL } from "../constants/project.js";

export interface ReleaseNoteEntry {
  version: string;
  date: string;
  highlights: string[];
}

const VERSION_HEADING = /^##[ \t]+\[([^\]]+)\](?:[ \t]*-[ \t]*(\S+))?[ \t]*$/;
const SECTION_HEADING = /^###[ \t]+(.+?)[ \t]*$/;
const HIGHLIGHTS_HEADING = /^highlights$/i;
const BULLET = /^[-*][ \t]+(.*\S)[ \t]*$/;

export function normalizeVersion(raw: string): string {
  const trimmed = raw.trim();
  return /^[vV]\d/.test(trimmed) ? trimmed.slice(1) : trimmed;
}

export function releaseTagUrl(version: string): string {
  return `${REPO_URL}/releases/tag/v${normalizeVersion(version)}`;
}

export function releaseNotesPageUrl(): string {
  return RELEASES_PAGE_URL;
}

export function extractReleaseNotes(markdown: string, limit: number): ReleaseNoteEntry[] {
  const max = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 0;
  if (max === 0) return [];

  const fields: { version: string; date: string; highlights: string[] }[] = [];
  let inHighlights = false;
  let collecting = false;

  for (const line of markdown.split(/\r?\n/)) {
    const versionHeading = VERSION_HEADING.exec(line);
    if (versionHeading !== null) {
      const version = normalizeVersion(versionHeading[1]);
      const date = versionHeading[2] ?? "";
      const skip = version.toLowerCase() === "unreleased";
      collecting = !skip;
      inHighlights = false;
      if (collecting) fields.push({ version, date, highlights: [] });
      continue;
    }

    if (!collecting) continue;

    const sectionHeading = SECTION_HEADING.exec(line);
    if (sectionHeading !== null) {
      inHighlights = inHighlights === false && HIGHLIGHTS_HEADING.test(sectionHeading[1]);
      continue;
    }

    if (!inHighlights) continue;

    const bullet = BULLET.exec(line);
    if (bullet !== null) {
      const current = fields.at(-1);
      current?.highlights.push(bullet[1].trim());
    }
  }

  return fields.slice(0, max).map((field) => ({
    version: field.version,
    date: field.date,
    highlights: field.highlights,
  }));
}

export function isCurrentVersion(entry: { version: string }, current: string): boolean {
  return entry.version !== "" && normalizeVersion(entry.version) === normalizeVersion(current);
}