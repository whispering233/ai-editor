// 通用 unified diff 的纯数据层（契约 = docs/ui/DESIGN.md `text-diff`）
//
// 消费者：调试页提示词对比（`components/debug/prompt-diff.tsx` 薄壳）与章历史抽屉（快照 → 当前）。
// 为什么要有行内字符级：中文长行改三个字时只做行级会把整行 200 字都标成「变了」，
// 读者得自己逐字找——那正是对比要省掉的事。
//
// 口径：
// - 行级差异用 jsdiff 的 `diffLines`（两段文本用 `\n` 分行）；
// - **删除块与紧随其后的新增块按行号对齐配对**，配上的行再做 `diffChars` 取字符级分段
//   （配对是启发式：两块的正文未必一一对应，但那比不配对更接近「我改了第 5 条」的真实意图）；
// - 输出顺序保持「先删后增」（与 git / GitHub 同一阅读习惯），配对只影响分段、不改行序。
import { diffChars, diffLines } from "diff";

/** 单次对比的文本长度上限（只在这里定义；调用点只传覆盖值） */
export const TEXT_DIFF_MAX_CHARS = 100_000;

/** 单次对比的差异行上限（只在这里定义；调用点只传覆盖值） */
export const TEXT_DIFF_MAX_ROWS = 3_000;

/** 一行里的一段字符：`changed` = 这段是改动处（渲染成加粗 + 下划线） */
export interface DiffSegment {
  text: string;
  changed: boolean;
}

export type DiffRowType = "same" | "add" | "del";

/** 一行差异（`text` 不含行尾换行） */
export interface DiffRow {
  type: DiffRowType;
  text: string;
  /** 字符级分段；`same` 行恒为空数组（整行未变，不需要端点标记） */
  segments: DiffSegment[];
}

/** 折叠后的展示项：一行差异，或一段被折叠的未变行 */
export type DiffItem = { type: "row"; row: DiffRow } | { type: "gap"; count: number };

/** 差异计数（块头显示 `+N / -M`） */
export interface DiffStats {
  added: number;
  removed: number;
  same: number;
}

/** 把 jsdiff 的 `value`（带行尾换行）切成行；末尾那个空串是换行符本身，不是空行 */
function linesOf(value: string): string[] {
  const parts = value.split("\n");
  if (parts[parts.length - 1] === "") parts.pop();
  return parts;
}

/** 两行对齐后的字符级分段（只给「配上的那一对」用） */
function pairSegments(left: string, right: string): { left: DiffSegment[]; right: DiffSegment[] } {
  const leftSegments: DiffSegment[] = [];
  const rightSegments: DiffSegment[] = [];
  for (const change of diffChars(left, right)) {
    if (change.value === "") continue;
    if (change.removed) leftSegments.push({ text: change.value, changed: true });
    else if (change.added) rightSegments.push({ text: change.value, changed: true });
    else {
      leftSegments.push({ text: change.value, changed: false });
      rightSegments.push({ text: change.value, changed: false });
    }
  }
  return { left: leftSegments, right: rightSegments };
}

/**
 * 行级差异（先删后增）；删除块与紧邻的新增块按行号对齐后补上字符级分段。
 * 两段完全相同时返回全是 `same` 的行（调用方据此显示「两段文本一致」）。
 */
export function diffTextRows(oldText: string, newText: string): DiffRow[] {
  // `ignoreNewlineAtEof`：末尾换行不该把整段最后一行判成「删 + 增」
  // （用户覆盖由服务端 `trim` 过，仍可能出现两侧一个带尾换行、一个不带）
  const changes = diffLines(oldText, newText, { ignoreNewlineAtEof: true });
  const rows: DiffRow[] = [];

  for (let index = 0; index < changes.length; index += 1) {
    const change = changes[index]!;
    const lines = linesOf(change.value);
    if (change.removed) {
      // 紧跟着的新增块按行号对齐：只借它的文本算字符级分段，**不改变「先删后增」的行序**
      const next = changes[index + 1];
      const pairedLines = next !== undefined && next.added ? linesOf(next.value) : [];
      for (const [offset, text] of lines.entries()) {
        const counterpart = pairedLines[offset];
        rows.push({
          type: "del",
          text,
          segments: counterpart === undefined ? [] : pairSegments(text, counterpart).left,
        });
      }
      continue;
    }
    if (change.added) {
      // 与上一块（删除块）对齐的那一份已经在上面算过；这里取同一对里的右半
      const previous = changes[index - 1];
      const pairedLines = previous !== undefined && previous.removed ? linesOf(previous.value) : [];
      for (const [offset, text] of lines.entries()) {
        const counterpart = pairedLines[offset];
        rows.push({
          type: "add",
          text,
          segments: counterpart === undefined ? [] : pairSegments(counterpart, text).right,
        });
      }
      continue;
    }
    for (const text of lines) rows.push({ type: "same", text, segments: [] });
  }

  return rows;
}

/** 计数（块头的 `+N / -M`；`same` 只为调试与测试方便） */
export function diffStats(rows: readonly DiffRow[]): DiffStats {
  let added = 0;
  let removed = 0;
  let same = 0;
  for (const row of rows) {
    if (row.type === "add") added += 1;
    else if (row.type === "del") removed += 1;
    else same += 1;
  }
  return { added, removed, same };
}

/**
 * 折叠未变段：连续未变行超过 `2 * context + 1` 时，只留首尾各 `context` 行，中间换成 `gap`。
 * `gap.count` = 被折叠掉的行数（**不含**留下的那几行），展开后由调用方直接渲染原始行。
 */
export function collapseDiff(rows: readonly DiffRow[], context = 1): DiffItem[] {
  const items: DiffItem[] = [];
  let index = 0;
  while (index < rows.length) {
    const row = rows[index]!;
    if (row.type !== "same") {
      items.push({ type: "row", row });
      index += 1;
      continue;
    }
    let end = index;
    while (end < rows.length && rows[end]!.type === "same") end += 1;
    const runLength = end - index;
    if (runLength <= context * 2 + 1) {
      for (let cursor = index; cursor < end; cursor += 1) items.push({ type: "row", row: rows[cursor]! });
    } else {
      for (let cursor = index; cursor < index + context; cursor += 1) items.push({ type: "row", row: rows[cursor]! });
      items.push({ type: "gap", count: runLength - context * 2 });
      for (let cursor = end - context; cursor < end; cursor += 1) items.push({ type: "row", row: rows[cursor]! });
    }
    index = end;
  }
  return items;
}