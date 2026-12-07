// 批注内联高亮（`Decoration.inline`，不落文档 / 不计字数 / 不进快照）
//
// 契约 = `docs/design/95-annotations.md` §4–§5、`docs/ui/DESIGN.md` `writing-page`「批注」。
// 技术路线与行内补全的灰字完全一致（`inline-suggestion.ts`）：装饰层只是**显示**，
// 文档 JSON 一个字节都不改——所以保存、快照、版本戳、409 冲突判定全都不受影响。
//
// 锚点匹配复用 `lib/annotation-anchor.ts` 的纯函数（与服务端无关的派生值）；这里只多做两件事：
// 1. 把「块内字符偏移」换算成 ProseMirror 文档位置（`pos + 1` = 块内第一个字符）
// 2. 点击命中高亮 → 回调（由页面打开抽屉并选中那一行）
//
// 一条批注只画一处：按文档顺序取第一个命中的块（与服务端「quote 必须落在同一块内」的口径对齐）。
import { createExtension, type Extension } from "@blocknote/core";
import { Plugin, PluginKey, type EditorState } from "prosemirror-state";
import { Decoration, DecorationSet, type EditorView } from "prosemirror-view";
import { findQuoteInBlock, type AnchorTarget } from "../../lib/annotation-anchor";

/** 高亮的 class（样式在 `blocknote.css`，色值走 token——禁内联色值） */
export const ANNOTATION_MARK_CLASS = "annotation-mark";

/** 装饰层句柄：设置数据 + 订阅点击 */
export interface AnnotationMarksHandle {
  /** 换一批批注（章节切换 / 审稿后刷新）：只在显示层生效，不改文档 */
  set(targets: readonly AnchorTarget[]): void;
  /** 订阅点击（返回取消订阅） */
  onClick(handler: (id: string) => void): () => void;
}

/**
 * 创建装饰扩展。**每个编辑器实例一个**（与行内补全同款）：句柄持有自己的状态与订阅集合，
 * 换 key 重挂 = 新实例，不会串到别的编辑器的批注。
 */
export function createAnnotationMarksExtension() {
  let targets: readonly AnchorTarget[] = [];
  let view: EditorView | null = null;
  const listeners = new Set<(id: string) => void>();
  const pluginKey = new PluginKey("aiAnnotationMarks");

  /** 重新渲染装饰（数据变化后必须通知 PM 重算，否则要等下一次输入才更新） */
  function refresh(): void {
    if (view === null) return;
    const { state } = view;
    // 空事务：不改文档、不移动光标，只为让 decorations 重新求值
    view.dispatch(state.tr.setMeta("annotationMarksRefresh", Date.now()));
  }

  const definition: Extension<unknown, "aiAnnotationMarks"> = {
    key: "aiAnnotationMarks",
    prosemirrorPlugins: [
      new Plugin<null>({
        key: pluginKey,
        state: {
          init: () => null,
          apply: () => null, // 装饰完全由闭包里的 targets 决定，不需要插件态
        },
        props: {
          decorations: (state: EditorState) => {
            if (targets.length === 0) return DecorationSet.empty;
            const pending = new Map(targets.map((target) => [target.id, target.quote]));
            const decorations: Decoration[] = [];
            state.doc.descendants((node: { isTextblock: boolean; textContent: string }, pos: number) => {
              if (pending.size === 0) return false;
              if (!node.isTextblock) return true;
              const base = pos + 1; // 块内第一个字符的文档位置
              for (const [id, quote] of [...pending]) {
                const hit = findQuoteInBlock(node.textContent, quote);
                if (hit === null) continue;
                decorations.push(
                  Decoration.inline(base + hit.from, base + hit.to, {
                    class: ANNOTATION_MARK_CLASS,
                    "data-annotation-id": id,
                  }),
                );
                pending.delete(id); // 一条只画一处
              }
              return true;
            });
            return DecorationSet.create(state.doc, decorations);
          },
          handleClickOn: (_view: EditorView, _pos: number, _node: unknown, _nodePos: number, event: MouseEvent) => {
            const target = (event.target as HTMLElement | null)?.closest?.("[data-annotation-id]");
            const id = target?.getAttribute("data-annotation-id");
            if (typeof id !== "string") return false;
            for (const listener of listeners) listener(id);
            return true; // 命中高亮 = 打开抽屉，不把点击落到正文光标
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
    // 显式标注键的字面量类型（同 inline-suggestion 的注释：退化成 string 会静默落到工厂函数重载）
    extension: createExtension(definition),
    handle: {
      set(next: readonly AnchorTarget[]) {
        targets = next;
        refresh();
      },
      onClick(handler: (id: string) => void) {
        listeners.add(handler);
        return () => {
          listeners.delete(handler);
        };
      },
    },
  };
}
