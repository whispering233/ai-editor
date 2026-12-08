// 查找 / 替换的装饰层与命令（契约 = docs/design/97-find-replace.md §3–§5）。
//
// 与批注 / 实体 / 行内补全同构：`createExtension({ prosemirrorPlugins })` + 闭包句柄。
// 装饰层只是**显示**（`Decoration.inline`），文档 JSON 一个字节都不改 ⇒ 保存 / 快照 / 版本戳不受影响。
// 命中位置不缓存：每次由「当前 doc + query」现算（撤销、外部改写后自动正确）。
//
// 搜索层永不吃点击 / 悬停：不注册 `handleClickOn` / 不挂事件，点击归批注层、悬停归实体层。
import { createExtension, type Extension } from "@blocknote/core";
import { Plugin, PluginKey, TextSelection, type EditorState } from "prosemirror-state";
import { Decoration, DecorationSet, type EditorView } from "prosemirror-view";
import { FIND_MAX_MATCHES, findMatches, nextMatchIndex } from "../../lib/find-replace";

/** 全部命中的底色 class（样式在 blocknote.css，色值走 token） */
export const FIND_MATCH_CLASS = "find-match";
/** 当前命中的描边 class（与底色叠加） */
export const FIND_MATCH_CURRENT_CLASS = "find-match-current";

export interface FindSnapshot {
  /** 命中总数（封顶 FIND_MAX_MATCHES） */
  total: number;
  /** 当前命中下标（0 基；无命中 = -1） */
  current: number;
}

export interface FindReplaceHandle {
  /** 设置查询词与大小写口径（命中从第一处重新算起，不移动光标） */
  setQuery(query: string, options: { caseSensitive: boolean }): void;
  /** 清空查询与装饰（关条时调用） */
  clear(): void;
  /** 当前命中快照（现算；React 侧用于计数显示） */
  snapshot(): FindSnapshot;
  /** 下一个 / 上一个（会选中并滚动到命中处） */
  next(): void;
  prev(): void;
  /** 替换当前命中（单事务）；返回替换处数（0 = 无命中） */
  replaceCurrent(replacement: string): number;
  /** 全部替换（**一个事务** = 一次撤销）；返回替换处数 */
  replaceAll(replacement: string): number;
  /** 订阅命中变化（输入改动导致命中数变化时也会推送） */
  subscribe(listener: (snapshot: FindSnapshot) => void): () => void;
}

interface DocHit {
  from: number;
  to: number;
}

/**
 * 创建查找扩展。**每个编辑器实例一个**（与另外三层装饰同款）：换 key 重挂 = 新实例，
 * 不会把上一章的查询 / 命中带过去。
 */
export function createFindReplaceExtension() {
  let query = "";
  let caseSensitive = false;
  let current = -1;
  let view: EditorView | null = null;
  let lastNotified = "";
  const listeners = new Set<(snapshot: FindSnapshot) => void>();
  const pluginKey = new PluginKey("aiFindReplace");

  /** 当前 doc 下的全部命中（块内匹配，位置换算成文档坐标） */
  function collect(state: EditorState): DocHit[] {
    if (query === "") return [];
    const hits: DocHit[] = [];
    state.doc.descendants((node, pos) => {
      if (hits.length >= FIND_MAX_MATCHES) return false;
      if (!node.isTextblock) return true;
      const base = pos + 1; // 块内第一个字符的文档位置
      for (const match of findMatches(node.textContent, query, { caseSensitive })) {
        hits.push({ from: base + match.from, to: base + match.to });
        if (hits.length >= FIND_MAX_MATCHES) break;
      }
      return true;
    });
    return hits;
  }

  /** 把越界的 current 收敛到合法区间；无命中 = -1 */
  function clampCurrent(total: number): void {
    if (total <= 0) {
      current = -1;
      return;
    }
    if (current < 0 || current >= total) current = 0;
  }

  function computeSnapshot(): FindSnapshot {
    const total = view === null ? 0 : collect(view.state).length;
    clampCurrent(total);
    return { total, current };
  }

  /** 推送命中快照（相同快照不重复推送：条打开时每个按键都会走 update） */
  function notify(): void {
    const snapshot = computeSnapshot();
    const key = `${snapshot.total}:${snapshot.current}`;
    if (key === lastNotified) return;
    lastNotified = key;
    for (const listener of listeners) listener(snapshot);
  }

  /** 数据变化后让 PM 重算装饰（空事务：不改文档、不移动光标） */
  function refresh(): void {
    if (view === null) return;
    view.dispatch(view.state.tr.setMeta(pluginKey, { refresh: true }));
  }

  function move(direction: 1 | -1): void {
    if (view === null) return;
    const hits = collect(view.state);
    if (hits.length === 0) {
      current = -1;
      notify();
      return;
    }
    current = nextMatchIndex(current, hits.length, direction);
    const target = hits[current];
    if (target === undefined) return;
    view.dispatch(
      view.state.tr
        .setSelection(TextSelection.create(view.state.doc, target.from, target.to))
        .scrollIntoView(),
    );
    notify();
  }

  const definition: Extension<unknown, "aiFindReplace"> = {
    key: "aiFindReplace",
    prosemirrorPlugins: [
      new Plugin<null>({
        key: pluginKey,
        state: {
          init: () => null,
          apply: () => null, // 装饰完全由闭包里的 query / current 决定，不需要插件态
        },
        props: {
          decorations: (state: EditorState) => {
            const hits = collect(state);
            if (hits.length === 0) return DecorationSet.empty;
            clampCurrent(hits.length);
            const decorations = hits.map((hit, index) =>
              Decoration.inline(hit.from, hit.to, {
                class:
                  index === current
                    ? `${FIND_MATCH_CLASS} ${FIND_MATCH_CURRENT_CLASS}`
                    : FIND_MATCH_CLASS,
              }),
            );
            return DecorationSet.create(state.doc, decorations);
          },
        },
        view: (editorView: EditorView) => {
          view = editorView;
          return {
            update: (nextView: EditorView, prevState: EditorState) => {
              // 文档变了（输入 / 撤销 / 替换）⇒ 命中数可能变，重算并推送
              if (nextView.state.doc !== prevState.doc) notify();
            },
            destroy: () => {
              view = null;
            },
          };
        },
      }),
    ],
  };

  const handle: FindReplaceHandle = {
    setQuery(nextQuery, options) {
      query = nextQuery;
      caseSensitive = options.caseSensitive;
      current = -1;
      lastNotified = "";
      refresh();
      notify();
    },
    clear() {
      query = "";
      caseSensitive = false;
      current = -1;
      lastNotified = "";
      refresh();
      notify();
    },
    snapshot: computeSnapshot,
    next() {
      move(1);
    },
    prev() {
      move(-1);
    },
    replaceCurrent(replacement) {
      if (view === null) return 0;
      const hits = collect(view.state);
      if (hits.length === 0) {
        current = -1;
        notify();
        return 0;
      }
      clampCurrent(hits.length);
      const target = hits[current];
      if (target === undefined) return 0;
      // 单事务：一次 Ctrl+Z 退掉这一次替换
      view.dispatch(view.state.tr.insertText(replacement, target.from, target.to));
      notify();
      return 1;
    },
    replaceAll(replacement) {
      if (view === null) return 0;
      const hits = collect(view.state);
      if (hits.length === 0) {
        notify();
        return 0;
      }
      // **一个事务**：按位置降序写进同一个 tr（前面的位置不会被后面的替换推漂），
      // 因此一次 Ctrl+Z 能整体回退（docs/design/97-find-replace.md §4）。
      const tr = view.state.tr;
      for (let index = hits.length - 1; index >= 0; index -= 1) {
        const hit = hits[index];
        if (hit !== undefined) tr.insertText(replacement, hit.from, hit.to);
      }
      const first = hits[0];
      if (first !== undefined) {
        // 光标落第一处替换末尾（不丢到文首）
        tr.setSelection(TextSelection.create(tr.doc, first.from + replacement.length));
      }
      view.dispatch(tr.scrollIntoView());
      current = -1;
      notify();
      return hits.length;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };

  return {
    // 显式标注键的字面量类型（同 inline-suggestion：退化成 string 会静默落到工厂函数重载）
    extension: createExtension(definition),
    handle,
  };
}
