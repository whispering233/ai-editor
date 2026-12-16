import { PluginKey, type EditorState } from "prosemirror-state";
import { Decoration, DecorationSet, type EditorView } from "prosemirror-view";
import { buildEntityDictionary, findEntityMatches, type EntityDictionary } from "@whispering233/ai-editor-shared";
import { entityWordToId, type EntityMarkTarget } from "../../lib/entity-highlight";
import { createViewBoundExtension } from "./view-plugin";

export const ENTITY_MARK_CLASS = "entity-mark";

export interface EntityHoverPayload {
  id: string;
  rect: DOMRect;
}

export interface EntityMarksHandle {
  set(targets: readonly EntityMarkTarget[]): void;
  onHover(handler: (hover: EntityHoverPayload | null) => void): () => void;
}

export function createEntityMarksExtension() {
  let targets: readonly EntityMarkTarget[] = [];
  let dictionary: EntityDictionary = buildEntityDictionary([]);
  let wordToId = new Map<string, string>();
  const listeners = new Set<(hover: EntityHoverPayload | null) => void>();
  const pluginKey = new PluginKey("aiEntityMarks");

  function rebuild(): void {
    dictionary = buildEntityDictionary(targets);
    wordToId = entityWordToId(targets);
  }

  function emit(hover: EntityHoverPayload | null): void {
    for (const listener of listeners) listener(hover);
  }

  const bound = createViewBoundExtension({
    extensionKey: "aiEntityMarks",
    pluginKey,
    refreshKey: "entityMarksRefresh",
    props: {
      decorations: (state: EditorState) => {
        if (targets.length === 0) return DecorationSet.empty;
        const decorations: Decoration[] = [];
        state.doc.descendants((node: { isTextblock: boolean; textContent: string }, pos: number) => {
          if (!node.isTextblock) return true;
          const base = pos + 1;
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
          return false;
        },
        mouseout: (_view: EditorView, event: MouseEvent) => {
          const element = (event.target as HTMLElement | null)?.closest?.("[data-entity-id]");
          if (element === null || element === undefined) return false;
          const related = event.relatedTarget as Node | null;
          if (related !== null && element.contains(related)) return false;
          emit(null);
          return false;
        },
      },
    },
  });

  return {
    extension: bound.extension,
    handle: {
      set(next: readonly EntityMarkTarget[]) {
        targets = next;
        rebuild();
        bound.refresh(Date.now());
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
