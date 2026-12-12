import { createExtension, type Extension } from "@blocknote/core";
import { Plugin, PluginKey, TextSelection, type EditorState } from "prosemirror-state";
import { Decoration, DecorationSet, type EditorView } from "prosemirror-view";
import { FIND_MAX_MATCHES, findMatches, nextMatchIndex } from "../../lib/find-replace";

export const FIND_MATCH_CLASS = "find-match";
export const FIND_MATCH_CURRENT_CLASS = "find-match-current";

export interface FindSnapshot {
  total: number;
  current: number;
}

export interface FindReplaceHandle {
  setQuery(query: string, options: { caseSensitive: boolean }): void;
  clear(): void;
  snapshot(): FindSnapshot;
  next(): void;
  prev(): void;
  replaceCurrent(replacement: string): number;
  replaceAll(replacement: string): number;
  subscribe(listener: (snapshot: FindSnapshot) => void): () => void;
}

interface DocHit {
  from: number;
  to: number;
}

export function createFindReplaceExtension() {
  let query = "";
  let caseSensitive = false;
  let current = -1;
  let view: EditorView | null = null;
  let lastNotified = "";
  const listeners = new Set<(snapshot: FindSnapshot) => void>();
  const pluginKey = new PluginKey("aiFindReplace");

  function collect(state: EditorState): DocHit[] {
    if (query === "") return [];
    const hits: DocHit[] = [];
    state.doc.descendants((node, pos) => {
      if (hits.length >= FIND_MAX_MATCHES) return false;
      if (!node.isTextblock) return true;
      const base = pos + 1;
      for (const match of findMatches(node.textContent, query, { caseSensitive })) {
        hits.push({ from: base + match.from, to: base + match.to });
        if (hits.length >= FIND_MAX_MATCHES) break;
      }
      return true;
    });
    return hits;
  }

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

  function notify(): void {
    const snapshot = computeSnapshot();
    const key = `${snapshot.total}:${snapshot.current}`;
    if (key === lastNotified) return;
    lastNotified = key;
    for (const listener of listeners) listener(snapshot);
  }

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
          apply: () => null,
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
      const tr = view.state.tr;
      for (let index = hits.length - 1; index >= 0; index -= 1) {
        const hit = hits[index];
        if (hit !== undefined) tr.insertText(replacement, hit.from, hit.to);
      }
      const first = hits[0];
      if (first !== undefined) {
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
    extension: createExtension(definition),
    handle,
  };
}
