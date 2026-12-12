import { createExtension, type Extension } from "@blocknote/core";
import { Plugin, PluginKey, type EditorState } from "prosemirror-state";
import { Decoration, DecorationSet, type EditorView } from "prosemirror-view";
import { findQuoteInBlock, type AnchorTarget } from "../../lib/annotation-anchor";

export const ANNOTATION_MARK_CLASS = "annotation-mark";

export interface AnnotationMarksHandle {
  set(targets: readonly AnchorTarget[]): void;
  onClick(handler: (id: string) => void): () => void;
}

export function createAnnotationMarksExtension() {
  let targets: readonly AnchorTarget[] = [];
  let view: EditorView | null = null;
  const listeners = new Set<(id: string) => void>();
  const pluginKey = new PluginKey("aiAnnotationMarks");

  function refresh(): void {
    if (view === null) return;
    const { state } = view;
    view.dispatch(state.tr.setMeta("annotationMarksRefresh", Date.now()));
  }

  const definition: Extension<unknown, "aiAnnotationMarks"> = {
    key: "aiAnnotationMarks",
    prosemirrorPlugins: [
      new Plugin<null>({
        key: pluginKey,
        state: {
          init: () => null,
          apply: () => null,
        },
        props: {
          decorations: (state: EditorState) => {
            if (targets.length === 0) return DecorationSet.empty;
            const pending = new Map(targets.map((target) => [target.id, target.quote]));
            const decorations: Decoration[] = [];
            state.doc.descendants((node: { isTextblock: boolean; textContent: string }, pos: number) => {
              if (pending.size === 0) return false;
              if (!node.isTextblock) return true;
              const base = pos + 1;
              for (const [id, quote] of [...pending]) {
                const hit = findQuoteInBlock(node.textContent, quote);
                if (hit === null) continue;
                decorations.push(
                  Decoration.inline(base + hit.from, base + hit.to, {
                    class: ANNOTATION_MARK_CLASS,
                    "data-annotation-id": id,
                  }),
                );
                pending.delete(id);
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
            return true;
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
