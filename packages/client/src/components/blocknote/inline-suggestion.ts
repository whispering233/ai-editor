import { createExtension, type Extension, type ExtensionFactoryInstance } from "@blocknote/core";
import { Plugin, PluginKey, type EditorState } from "prosemirror-state";
import { Decoration, DecorationSet, type EditorView } from "prosemirror-view";

export const GHOST_TEXT_CLASS = "ai-inline-suggestion";
export const PENDING_TEXT_CLASS = "ai-inline-suggestion-pending";

interface GhostState {
  text: string;
}

interface GhostStateUpdate extends GhostState {
  readonly clear?: boolean;
}

const ghostKey = new PluginKey<GhostState | null>("aiInlineSuggestion");

export interface GhostTextHandle {
  setText(text: string): void;
  clear(): void;
  current(): string;
  onActivity(listener: () => void): () => void;
  setPending(value: boolean): void;
  onDismiss(listener: () => void): () => void;
  onAccept(listener: (text: string) => void): () => void;
  beforeCursor(): string;
}

function stateOf(state: EditorState): GhostState | null {
  return ghostKey.getState(state) ?? null;
}

export function createGhostTextExtension(): {
  extension: ExtensionFactoryInstance;
  handle: GhostTextHandle;
} {
  let view: EditorView | null = null;
  const acceptListeners = new Set<(text: string) => void>();
  const dismissListeners = new Set<() => void>();
  const activityListeners = new Set<() => void>();
  const pendingKey = new PluginKey<boolean>("aiInlineSuggestionPending");
  const PENDING_TEXT = "…";

  const dispatch = (update: GhostStateUpdate | null): void => {
    if (view === null) return;
    view.dispatch(view.state.tr.setMeta(ghostKey, update));
  };

  const handle: GhostTextHandle = {
    setText: (text) => {
      if (view === null) return;
      const tr = view.state.tr.setMeta(ghostKey, text === "" ? null : { text });
      if (text !== "") tr.setMeta(pendingKey, false);
      view.dispatch(tr);
    },
    clear: () => dispatch(null),
    current: () => (view === null ? "" : (stateOf(view.state)?.text ?? "")),
    setPending: (value) => {
      if (view === null) return;
      view.dispatch(view.state.tr.setMeta(pendingKey, value));
    },
    onActivity: (listener) => {
      activityListeners.add(listener);
      return () => activityListeners.delete(listener);
    },
    onDismiss: (listener) => {
      dismissListeners.add(listener);
      return () => dismissListeners.delete(listener);
    },
    onAccept: (listener) => {
      acceptListeners.add(listener);
      return () => acceptListeners.delete(listener);
    },
    beforeCursor: () => {
      if (view === null) return "";
      const { doc, selection } = view.state;
      return doc.textBetween(0, selection.from, "\n", "\n");
    },
  };

  const accept = (): boolean => {
    if (view === null || view.composing) return false;
    const ghost = stateOf(view.state);
    if (ghost === null || ghost.text.trim() === "") return false;
    const { state } = view;
    for (const listener of acceptListeners) listener(ghost.text);
    const tr = state.tr.insertText(ghost.text, state.selection.from);
    tr.setMeta(ghostKey, null);
    view.dispatch(tr.scrollIntoView());
    return true;
  };

  const dismiss = (): boolean => {
    if (view === null) return false;
    const hasGhost = stateOf(view.state) !== null;
    if (!hasGhost && pendingKey.getState(view.state) !== true) return false;
    dispatch(null);
    for (const listener of dismissListeners) listener();
    return true;
  };

  const definition: Extension<unknown, "aiInlineSuggestion"> = {
    key: "aiInlineSuggestion",
    prosemirrorPlugins: [
      new Plugin<GhostState | null>({
        key: ghostKey,
        state: {
          init: () => null,
          apply: (tr, value) => {
            const meta = tr.getMeta(ghostKey) as GhostStateUpdate | null | undefined;
            if (meta !== undefined) return meta === null ? null : { text: meta.text };
            if (tr.docChanged || tr.selectionSet) return null;
            return value;
          },
        },
        props: {
          decorations: (state) => {
            const ghost = stateOf(state);
            if (ghost === null || ghost.text === "") return DecorationSet.empty;
            const node = document.createElement("span");
            node.className = GHOST_TEXT_CLASS;
            node.setAttribute("contenteditable", "false");
            node.textContent = ghost.text;
            return DecorationSet.create(state.doc, [
              Decoration.widget(state.selection.from, node, { side: 1, ignoreSelection: true }),
            ]);
          },
          handleDOMEvents: {
            compositionstart: () => {
              dispatch(null);
              return false;
            },
          },
        },
        view: (editorView) => {
          view = editorView;
          return {
            update: (current, previous) => {
              if (current.state.doc.eq(previous.doc) && current.state.selection.eq(previous.selection)) return;
              for (const listener of activityListeners) listener();
            },
            destroy: () => {
              view = null;
            },
          };
        },
      }),
      new Plugin<boolean>({
        key: pendingKey,
        state: {
          init: () => false,
          apply: (tr, value) => {
            const meta = tr.getMeta(pendingKey) as boolean | undefined;
            if (meta !== undefined) return meta;
            if (tr.docChanged || tr.selectionSet) return false;
            return value;
          },
        },
        props: {
          decorations: (state) => {
            if (pendingKey.getState(state) !== true) return DecorationSet.empty;
            const node = document.createElement("span");
            node.className = PENDING_TEXT_CLASS;
            node.setAttribute("contenteditable", "false");
            node.setAttribute("aria-label", "正在生成补全");
            node.textContent = PENDING_TEXT;
            return DecorationSet.create(state.doc, [
              Decoration.widget(state.selection.from, node, { side: 1, ignoreSelection: true }),
            ]);
          },
        },
      }),
    ],
    keyboardShortcuts: {
      Tab: () => accept(),
      Escape: () => dismiss(),
    },
  };

  return { extension: createExtension(definition), handle };
}
