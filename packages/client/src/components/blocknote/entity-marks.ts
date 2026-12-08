// 实体内联高亮（`Decoration.inline`，不落文档 / 不计字数 / 不进快照）
//
// 契约 = docs/design/96-entity-highlight.md §3–§4；样式在 `blocknote.css`（`.entity-mark`）。
// 技术路线与批注高亮（`annotation-marks.ts`）同构：装饰层只是显示，文档 JSON 一个字节都不改。
//
// 与批注层的分工：批注挂 click（打开抽屉），实体**只挂 hover**（页面渲染悬停卡）；
// 两层可叠加，点击由批注的 `closest("[data-annotation-id]")` 判定，实体不抢。
//
// 匹配单源 = shared `findEntityMatches`（最长优先 + ASCII 边界）；词典 / 词 → 实体映射在
// `set` 时重建，不在每次事务里重复构建。

import { createExtension, type Extension } from "@blocknote/core";
import { Plugin, PluginKey, type EditorState } from "prosemirror-state";
import { Decoration, DecorationSet, type EditorView } from "prosemirror-view";
import { buildEntityDictionary, findEntityMatches, type EntityDictionary } from "@whispering233/ai-editor-shared";
import { entityWordToId, type EntityMarkTarget } from "../../lib/entity-highlight";

/** 高亮的 class（样式在 `blocknote.css`，色值走 token——禁内联色值） */
export const ENTITY_MARK_CLASS = "entity-mark";

/** 悬停载荷：id + 命中段的视口矩形（卡片位置由页面纯函数计算） */
export interface EntityHoverPayload {
  id: string;
  rect: DOMRect;
}

/** 装饰层句柄：设置名录 + 订阅悬停 */
export interface EntityMarksHandle {
  /** 换一批名录（开关 / 数据变更）：只在显示层生效，不改文档 */
  set(targets: readonly EntityMarkTarget[]): void;
  /** 订阅悬停（`null` = 离开）；返回取消订阅 */
  onHover(handler: (hover: EntityHoverPayload | null) => void): () => void;
}

/**
 * 创建实体高亮扩展。**每个编辑器实例一个**：句柄持有自己的状态与订阅集合，
 * 换 key 重挂 = 新实例，不会串到别的编辑器。
 */
export function createEntityMarksExtension() {
  let targets: readonly EntityMarkTarget[] = [];
  let dictionary: EntityDictionary = buildEntityDictionary([]);
  let wordToId = new Map<string, string>();
  let view: EditorView | null = null;
  const listeners = new Set<(hover: EntityHoverPayload | null) => void>();
  const pluginKey = new PluginKey("aiEntityMarks");

  /** 名录变化时重建词典 / 映射（不在 decorations 里重复构建） */
  function rebuild(): void {
    dictionary = buildEntityDictionary(targets);
    wordToId = entityWordToId(targets);
  }

  /** 重新渲染装饰（数据变化后必须通知 PM 重算，否则要等下一次输入才更新） */
  function refresh(): void {
    if (view === null) return;
    const { state } = view;
    // 空事务：不改文档、不移动光标，只为让 decorations 重新求值
    view.dispatch(state.tr.setMeta("entityMarksRefresh", Date.now()));
  }

  function emit(hover: EntityHoverPayload | null): void {
    for (const listener of listeners) listener(hover);
  }

  const definition: Extension<unknown, "aiEntityMarks"> = {
    key: "aiEntityMarks",
    prosemirrorPlugins: [
      new Plugin<null>({
        key: pluginKey,
        state: {
          init: () => null,
          apply: () => null, // 装饰完全由闭包里的 targets / dictionary 决定
        },
        props: {
          decorations: (state: EditorState) => {
            if (targets.length === 0) return DecorationSet.empty;
            const decorations: Decoration[] = [];
            state.doc.descendants((node: { isTextblock: boolean; textContent: string }, pos: number) => {
              if (!node.isTextblock) return true;
              const base = pos + 1; // 块内第一个字符的文档位置
              for (const match of findEntityMatches(node.textContent, dictionary)) {
                const id = wordToId.get(match.word);
                if (id === undefined) continue;
                decorations.push(
                  Decoration.inline(base + match.from, base + match.to, {
                    class: ENTITY_MARK_CLASS,
                    "data-entity-id": id,
                  }),
                );
              }
              return true;
            });
            return DecorationSet.create(state.doc, decorations);
          },
          handleDOMEvents: {
            mouseover: (_view: EditorView, event: MouseEvent) => {
              const element = (event.target as HTMLElement | null)?.closest?.("[data-entity-id]");
              if (element === null || element === undefined) return false;
              const id = element.getAttribute("data-entity-id");
              if (typeof id !== "string") return false;
              emit({ id, rect: element.getBoundingClientRect() });
              return false; // 不拦截编辑事件
            },
            mouseout: (_view: EditorView, event: MouseEvent) => {
              const element = (event.target as HTMLElement | null)?.closest?.("[data-entity-id]");
              if (element === null || element === undefined) return false;
              const related = event.relatedTarget as Node | null;
              if (related !== null && element.contains(related)) return false; // 在同一高亮内移动
              emit(null);
              return false;
            },
          },
        },
        view: (editorView: EditorView) => {
          view = editorView;
          return {
            destroy: () => {
              view = null;
            },
          };
        },
      }),
    ],
  };

  return {
    // 显式标注键的字面量类型（同 annotation-marks 的注释：退化成 string 会静默落到工厂函数重载）
    extension: createExtension(definition),
    handle: {
      set(next: readonly EntityMarkTarget[]) {
        targets = next;
        rebuild();
        refresh();
      },
      onHover(handler: (hover: EntityHoverPayload | null) => void) {
        listeners.add(handler);
        return () => {
          listeners.delete(handler);
        };
      },
    },
  };
}
