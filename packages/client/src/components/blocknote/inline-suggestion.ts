// 章正文行内补全的**装饰层**（契约 = docs/design/90-inline-completion.md §6、docs/ui/DESIGN.md `inline-suggestion`）
//
// 为什么是 decoration 而不是往文档里插文本：灰字**不属于正文**——不落盘、不计章字数、不进历史快照、
// 不进备份。只有作者按 `Tab` 的那一刻才用**一个事务**写进文档（⇒ 一次 `Ctrl+Z` 撤销整段）。
//
// 与 React 的接线只有一个句柄（`GhostTextHandle`）：流式增量调 `setText`，失效面调 `clear`，
// 采纳后通过 `onAccept` 通知页面（那一笔不计入码字增量）。
//
// **开关不靠增删扩展**：块编辑器是非受控的，重挂会丢光标与未保存态 ⇒ 启停读的是`DocumentEditor` 的 ref，
// 由调用点在触发前判断（见 `document-editor.tsx` 的 `api.setInlineSuggestion`）。
import { createExtension, type Extension, type ExtensionFactoryInstance } from "@blocknote/core";
import { Plugin, PluginKey, type EditorState } from "prosemirror-state";
import { Decoration, DecorationSet, type EditorView } from "prosemirror-view";

/** 灰字节点的类名（样式唯一入口 = `blocknote.css`；`design-discipline.test.ts` 锁色值不越界） */
export const GHOST_TEXT_CLASS = "ai-inline-suggestion";
/** 「等待中」占位的类名（样式唯一入口同 `blocknote.css`）。**不是**可采纳内容 */
export const PENDING_TEXT_CLASS = "ai-inline-suggestion-pending";

/** 插件状态：当前提议文本（`null` = 没有提议） */
interface GhostState {
  text: string;
}

interface GhostStateUpdate extends GhostState {
  /** 显式清除标记（`text` 为空串时等价于清除；留字段是为了让 meta 可读） */
  readonly clear?: boolean;
}

const ghostKey = new PluginKey<GhostState | null>("aiInlineSuggestion");

/** 装饰层对外的唯一句柄（页面 / 流式消费者只经它接触编辑器） */
export interface GhostTextHandle {
  /** 设置 / 替换当前提议（传空串 = 清除）；编辑器未挂载时是 no-op */
  setText(text: string): void;
  /** 清除当前提议 */
  clear(): void;
  /** 当前提议文本（没有 = 空串）；Esc 优先级判定要用 */
  current(): string;
  /** 订阅「正文或光标有变化」（自动触发据此重新计时）；返回取消订阅 */
  onActivity(listener: () => void): () => void;
  /** 告知装饰层「有一次请求在途」：首字未到也该吃 Esc（否则取消不掉，灰字 1s 后照样冒出） */
  setPending(value: boolean): void;
  /** 订阅「作者按 Esc 忽略了提议」（页面据此撤销在途流）；返回取消订阅 */
  onDismiss(listener: () => void): () => void;
  /** 订阅「作者采纳了提议」（回调参数 = 落进正文的文本）；返回取消订阅 */
  onAccept(listener: (text: string) => void): () => void;
  /** 光标前的纯文本（块间以换行分隔）；编辑器未挂载 = 空串。注入段由调用方按上界裁 */
  beforeCursor(): string;
}

/** 取插件状态（`undefined` 也是「没有提议」） */
function stateOf(state: EditorState): GhostState | null {
  return ghostKey.getState(state) ?? null;
}

/**
 * 创建补全装饰扩展 + 句柄。
 *
 * 一个编辑器实例一个（`BlockNoteView` 非受控，重挂 = 新实例 ⇒ 句柄也跟着换）。
 */
export function createGhostTextExtension(): {
  // **不要写 `ReturnType<typeof createExtension>`**：重载函数的 ReturnType 取最后一个重载
  //（= 工厂函数的返回），与 `extensions` 需要的 `ExtensionFactoryInstance` 不是一回事。
  extension: ExtensionFactoryInstance;
  handle: GhostTextHandle;
} {
  let view: EditorView | null = null;
  const acceptListeners = new Set<(text: string) => void>();
  const dismissListeners = new Set<() => void>();
  const activityListeners = new Set<() => void>();
  /**
   * 「有在途请求」的**唯一事实源** = 插件状态（不是闭包变量）。
   *
   * 因为它要驱动装饰：首字 1–3 秒才到，这段时间光标处得有个极轻的占位，
   * 否则作者不知道按键生效没有，会再按一次（第二次会 abort 第一次）。
   * 用状态才能让装饰跟着重算；Esc 也从这里读「该不该吃掉自己」。
   */
  const pendingKey = new PluginKey<boolean>("aiInlineSuggestionPending");
  const PENDING_TEXT = "…";

  const dispatch = (update: GhostStateUpdate | null): void => {
    if (view === null) return;
    view.dispatch(view.state.tr.setMeta(ghostKey, update));
  };

  const handle: GhostTextHandle = {
    setText: (text) => {
      // 单段约束由调用方的 shared 纯函数负责；这里只负责「有没有字可显示」
      if (view === null) return;
      const tr = view.state.tr.setMeta(ghostKey, text === "" ? null : { text });
      // 有字了就不该再显示「等待中」占位（同一事务里一起改，避免闪一下两样都在）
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

  /** 采纳：一个事务插入整段 ⇒ 一次撤销回退整段；随后清空装饰 */
  const accept = (): boolean => {
    if (view === null || view.composing) return false; // 中文输入法组合态不抢 Tab
    const ghost = stateOf(view.state);
    if (ghost === null || ghost.text.trim() === "") return false;
    const { state } = view;
    // **先通知、后 dispatch**：`view.dispatch` 会同步触发 BlockNote 的 `onChange`，若此时还没标记
    // 「这一笔是采纳」，码字统计会把 AI 的字算成作者写的（实测：采纳 145 字 → 本次码字 145）。
    for (const listener of acceptListeners) listener(ghost.text);
    const tr = state.tr.insertText(ghost.text, state.selection.from);
    tr.setMeta(ghostKey, null);
    view.dispatch(tr.scrollIntoView());
    return true;
  };

  /**
   * 忽略：有提议**或有在途请求**才吃 Esc，否则让事件继续冒泡（专注模式的 Esc 退出生效）。
   *
   * 「在途」这一支不能省：首字实测 1–3 秒才到，作者在这段时间按 Esc 就是「我不要了」，
   * 若只认已显示的灰字，请求会继续跑、1 秒后灰字照样冒出（= 按了没反应）。
   */
  const dismiss = (): boolean => {
    if (view === null) return false;
    const hasGhost = stateOf(view.state) !== null;
    if (!hasGhost && pendingKey.getState(view.state) !== true) return false;
    dispatch(null);
    // 忽略 ≠ 只是不显示：在途流必须断，否则下一笔增量会把灰字重新填回来（实测 120ms 消失、3s 复现）
    for (const listener of dismissListeners) listener();
    return true;
  };

  // 显式标注（**键要写成字面量类型**）：`createExtension` 的第一个重载从参数里推断 `Key`，
  // 若 `Ext["key"]` 退化成 `string`，`Ext extends Extension<State, Key>` 不成立，会静默落到
  // 「工厂函数」那个重载并返回一个 `options` 形参的函数——类型对不上，运行期也不会注册扩展。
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
            // 任何输入 / 光标移动 / 选区变化都让提议失效（「继续打字即失效」）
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
          // 组合态（中文输入法）期间不显示灰字：候选还没落字，插在光标处没有意义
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
            // 每次事务后比较：文档或选区变了就视为「作者有动作」，自动触发据此重新计时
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
      // 「等待中」占位：只有存在在途请求且还没有灰字时才显示
      new Plugin<boolean>({
        key: pendingKey,
        state: {
          init: () => false,
          apply: (tr, value) => {
            const meta = tr.getMeta(pendingKey) as boolean | undefined;
            if (meta !== undefined) return meta;
            // 一旦有输入或光标移动，就不再是「等着AI」的状态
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
