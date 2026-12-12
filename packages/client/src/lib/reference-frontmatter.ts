const TITLE_LINE = /^title\s*:\s*(.*)$/i;

export function fileNameWithoutExtension(fileName: string): string {
  const base = fileName.replace(/\.(md|markdown)$/i, "").trim();
  return base === "" ? fileName : base;
}

function normalizeTitle(raw: string): string | null {
  const value = raw
    .trim()
    .replace(/^(['"])(.*)\1$/, "$2")
    .trim();
  return value === "" ? null : value;
}

function readTitle(frontmatterLines: string[]): string | null {
  for (const line of frontmatterLines) {
    const matched = TITLE_LINE.exec(line);
    if (matched !== null) return normalizeTitle(matched[1]);
  }
  return null;
}

export function parseReferenceFrontmatter(
  fileName: string,
  text: string,
): { name: string; body: string } {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  const fallbackName = fileNameWithoutExtension(fileName);
  if (lines[0]?.trim() !== "---") return { name: fallbackName, body: text };
  const closing = lines.findIndex((line, index) => index > 0 && line.trim() === "---");
  if (closing === -1) return { name: fallbackName, body: text };
  return {
    name: readTitle(lines.slice(1, closing)) ?? fallbackName,
    body: lines.slice(closing + 1).join("\n"),
  };
}
