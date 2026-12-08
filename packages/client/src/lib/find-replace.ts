// 章内查找 / 替换的纯逻辑（契约 = docs/design/97-find-replace.md §2–§3）。
// 这里只放**不依赖 DOM、可单测**的判定与匹配；装饰层 = components/blocknote/find-replace.ts。
//
// - `isEditorTarget` 是「Mod+F 接管面」的唯一判据：**只认块编辑器**（`.bn-container` 内）。
//   不要复用 `isEditableShortcutTarget`（那是全站输入框：写作 rail 搜索框 / 列表筛选框都会命中，
//   照抄会把浏览器原生查找抢掉）。
// - 匹配用**正则**而不是 `indexOf` + 小写化：`i` 标志在原文上做大小写折叠，索引不会因
//   `toLowerCase()` 改变长度（土耳其 İ / ß）而漂移；正则元字符统一转义。
// - 命中数封顶 `FIND_MAX_MATCHES`：超长章 + 单字查询不得把事务与装饰撑爆。

/** `Mod+F` 的主键（`KeyboardEvent.key` 小写；键位清单引用同一常量） */
export const FIND_SHORTCUT_KEY = "f";

/** 单次查找保留的命中上限（超出只保留前 N 处，条内明示） */
export const FIND_MAX_MATCHES = 500;

/** 从编辑器选区带入查找框的最大长度（避免整段粘贴塞满输入框） */
export const FIND_MAX_QUERY_CHARS = 100;

export interface FindMatch {
  /** 文本块内的起始偏移（含） */
  from: number;
  /** 文本块内的结束偏移（不含） */
  to: number;
}

/** 结构化最小目标（= DOM `Element.closest` 的形状，便于 node 单测） */
type ClosestTarget = { closest(selector: string): object | null };

/** 事件目标是否落在块编辑器内（查找条接管 `Mod+F` 的唯一判据） */
export function isEditorTarget(target?: ClosestTarget | null): boolean {
  return target?.closest(".bn-container") != null;
}

/** 查找快捷键的事件形状（只取判定需要的字段） */
export interface FindKeyEvent {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  target?: ClosestTarget | null;
}

/** `Ctrl/Cmd + F`（不带 Alt / Shift）且焦点在编辑器内 → 由查找条接管 */
export function isFindShortcut(e: FindKeyEvent): boolean {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return false;
  if (e.key.toLowerCase() !== FIND_SHORTCUT_KEY) return false;
  return isEditorTarget(e.target);
}

/** 查找词归一：只做长度封顶（不 trim——用户可能刻意查行首空格） */
export function clampQuery(raw: string): string {
  return raw.length > FIND_MAX_QUERY_CHARS ? raw.slice(0, FIND_MAX_QUERY_CHARS) : raw;
}

/** 正则转义（只转元字符，其余原样） */
function escapeRegExp(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * 单个文本块内的全部命中（按出现顺序、不重叠、封顶 `FIND_MAX_MATCHES`）。
 * 空查询 = 零命中；`caseSensitive` 缺省 = 不区分大小写（中文不受影响）。
 */
export function findMatches(
  text: string,
  query: string,
  options: { caseSensitive?: boolean } = {},
): FindMatch[] {
  if (query === "" || text === "") return [];
  const re = new RegExp(escapeRegExp(query), options.caseSensitive === true ? "g" : "gi");
  const out: FindMatch[] = [];
  let hit: RegExpExecArray | null = re.exec(text);
  while (hit !== null) {
    out.push({ from: hit.index, to: hit.index + hit[0].length });
    if (out.length >= FIND_MAX_MATCHES) break;
    // query 非空 ⇒ 命中长度必 > 0；下面这行是防御（正则语义若变也不死循环）
    if (hit[0].length === 0) re.lastIndex += 1;
    hit = re.exec(text);
  }
  return out;
}

/**
 * 循环取下一处下标：`direction = 1` 下一个、`-1` 上一个。
 * `total <= 0` 返回 -1（无命中）；当前下标越界 / 未选（-1）时从首 / 尾开始。
 */
export function nextMatchIndex(current: number, total: number, direction: 1 | -1): number {
  if (total <= 0) return -1;
  if (current < 0 || current >= total) return direction === 1 ? 0 : total - 1;
  return (current + direction + total) % total;
}
