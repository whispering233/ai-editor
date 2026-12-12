export const MAX_PROJECTION_DEPTH = 200;

const LIST_ITEM_TYPES = new Set(["bulletListItem", "numberedListItem", "checkListItem"]);

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function isBlockArray(value: unknown): value is unknown[] {
  return Array.isArray(value) && value.every((item) => isObject(item));
}

function inlineToMd(content: unknown): string {
  if (!Array.isArray(content)) return "";
  let text = "";
  for (const item of content) {
    if (!isObject(item)) continue;
    if (item.type === "text" && typeof item.text === "string") {
      text += item.text;
    } else if (item.type === "link") {
      const label = inlineToMd(item.content);
      text += typeof item.href === "string" ? `[${label}](${item.href})` : label;
    }
  }
  return text;
}

function tableCellToMd(cell: unknown): string {
  return inlineToMd(cell).replace(/\r?\n/g, " ").replace(/\|/g, "\\|");
}

function tableToMd(content: Record<string, unknown>): string {
  const rows = Array.isArray(content.rows) ? content.rows : [];
  const lines: string[] = [];
  for (const row of rows) {
    if (!isObject(row) || !Array.isArray(row.cells)) continue;
    const cells = row.cells.map(tableCellToMd).join(" | ");
    if (lines.length === 0) {
      lines.push(`| ${cells} |`, `| ${row.cells.map(() => "---").join(" | ")} |`);
    } else {
      lines.push(`| ${cells} |`);
    }
  }
  return lines.join("\n");
}

function renderBlock(
  type: string,
  block: Record<string, unknown>,
  indent: string,
  marker: string,
): string {
  const props = isObject(block.props) ? block.props : {};
  switch (type) {
    case "paragraph":
      return indent + inlineToMd(block.content);
    case "heading": {
      const raw = typeof props.level === "number" ? Math.trunc(props.level) : 1;
      const level = Math.min(6, Math.max(1, raw));
      return `${indent}${"#".repeat(level)} ${inlineToMd(block.content)}`;
    }
    case "bulletListItem":
    case "numberedListItem":
    case "checkListItem":
      return indent + marker + inlineToMd(block.content);
    case "quote": {
      const lines = inlineToMd(block.content).split("\n");
      return lines.map((line) => (line === "" ? `${indent}>` : `${indent}> ${line}`)).join("\n");
    }
    case "codeBlock": {
      const language = typeof props.language === "string" ? props.language : "";
      return `${indent}\`\`\`${language}\n${inlineToMd(block.content)}\n${indent}\`\`\``;
    }
    case "divider":
      return `${indent}---`;
    case "image": {
      const caption = typeof props.caption === "string" ? props.caption : "";
      const alt = caption !== "" ? caption : typeof props.name === "string" ? props.name : "";
      return `${indent}![${alt}](${typeof props.url === "string" ? props.url : ""})`;
    }
    case "table":
      return isObject(block.content) && block.content.type === "tableContent"
        ? tableToMd(block.content)
        : "";
    default:
      return "";
  }
}

function walk(blocks: unknown[], depth: number, counters: number[], out: string[]): void {
  if (depth > MAX_PROJECTION_DEPTH) return;
  const indent = "  ".repeat(depth);
  let continuingNumberedRun = false;
  for (const block of blocks) {
    if (!isObject(block)) {
      continuingNumberedRun = false;
      continue;
    }
    const type = typeof block.type === "string" ? block.type : "";
    const isListItem = LIST_ITEM_TYPES.has(type);
    let marker = "";
    if (type === "numberedListItem") {
      if (!continuingNumberedRun) counters[depth] = 0;
      counters[depth] = (counters[depth] ?? 0) + 1;
      marker = `${counters[depth]}. `;
    } else if (type === "checkListItem") {
      marker = isObject(block.props) && block.props.checked === true ? "- [x] " : "- [ ] ";
    } else if (type === "bulletListItem") {
      marker = "- ";
    }
    continuingNumberedRun = type === "numberedListItem";

    const text = renderBlock(type, block, indent, marker);
    if (text.trim() !== "") out.push(text);

    const children = Array.isArray(block.children) ? block.children : [];
    if (children.length > 0) walk(children, isListItem ? depth + 1 : depth, counters, out);
  }
}

export function plainTextToParagraphBlocks(text: string): unknown[] {
  return text.split("\n").map((line) => ({
    type: "paragraph",
    content: line === "" ? [] : [{ type: "text", text: line }],
  }));
}

export function blocksToPlainMd(blocks: unknown): string {
  const chunks: string[] = [];
  try {
    if (Array.isArray(blocks)) walk(blocks, 0, [], chunks);
  } catch {
  }
  return chunks.join("\n\n").trim();
}
