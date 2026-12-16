import { createExtension, type Extension, type ExtensionFactoryInstance } from "@blocknote/core";
import { Plugin, type EditorState, type PluginKey, type PluginSpec, type PluginView } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";

export interface ViewBoundExtension<Key extends string> {
  readonly view: EditorView | null;
  refresh(meta: unknown): void;
  dispatchMeta(key: PluginKey | string, meta: unknown): void;
  extension: ExtensionFactoryInstance<Extension<unknown, Key>>;
}

export interface ViewBoundOptions<Key extends string, S> extends Partial<PluginSpec<S>> {
  extensionKey: Key;
  pluginKey: PluginKey<S>;
  update?: (view: EditorView, prevState: EditorState) => void;
  refreshKey?: PluginKey | string;
  extraPlugins?: readonly Plugin[];
  keyboardShortcuts?: Record<string, () => boolean>;
}

export function createViewBoundExtension<Key extends string, S = null>(options: ViewBoundOptions<Key, S>): ViewBoundExtension<Key> {
  const { extensionKey, pluginKey, update, refreshKey, extraPlugins, keyboardShortcuts, ...spec } = options;
  let view: EditorView | null = null;
  const dispatchMeta = (key: PluginKey | string, meta: unknown): void => {
    if (view !== null) view.dispatch(view.state.tr.setMeta(key, meta));
  };
  const plugin = new Plugin<S>({
    ...spec,
    key: pluginKey,
    view: (editorView): PluginView => {
      view = editorView;
      return {
        ...(update === undefined ? {} : { update: (next, prev) => update(next, prev) }),
        destroy: () => {
          view = null;
        },
      };
    },
  });
  const extension = createExtension({
    key: extensionKey,
    prosemirrorPlugins: [plugin, ...(extraPlugins ?? [])],
    ...(keyboardShortcuts === undefined ? {} : { keyboardShortcuts }),
  }) as ExtensionFactoryInstance<Extension<unknown, Key>>;
  return { get view() { return view; }, refresh: (meta) => dispatchMeta(refreshKey ?? pluginKey, meta), dispatchMeta, extension };
}
