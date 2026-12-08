// 块编辑器封装（卡 12.5）：章正文与参考资料正文共用（12.8 复用同一组件）。
// - 编辑器实例 = @blocknote/react 的 useCreateBlockNote —— **初始内容只在挂载时消费一次**
//   （BlockNote 非受控：外部改写内容必须换 key 重挂，见 chapter-editor.tsx 的 editorEpoch）
// - 视图 = @blocknote/ariakit 变体（DESIGN.md §Colors「块编辑器」登记的第二套表皮；样式随该包引入）
// - 常显写作工具条（卡 13.1）= 本组件的 children（EditorToolbar）：children 落在 `.bn-container` 内、
//   contentEditable **之外**（仍在 BlockNoteContext + ComponentsContext 之内），靠 blocknote.css 的
//   flex `order:-1` 提到编辑器上方；选中文字时的**浮动**工具条保持默认开启（两者并存，DESIGN.md 有意）
// - 改色唯一入口 = 同目录 blocknote.css（调用点不得写 --bn-* 覆盖或内联色值）
// - 导入导出（卡 12.6）：md ↔ 块的互转要实例才做得了，经 `DocumentEditorApi`（onReady 回调）递给页面；
//   纯函数层 lib/document-io.ts 不 import @blocknote
// - 主题随 useThemeMode()（html.dark = 全站主题唯一事实源），深浅两态各看一次像素
// - 写作面偏好（卡 13.2 / 13.3）：字体 / 字号 / 行高 / 纸张 / 纹理 / 段首缩进经 `useWritingPrefs` 取全局一份，
//   以 CSS 变量（`--writing-*` / `--paper-bg`）与容器属性（`data-writing-paper` / `data-writing-indent`）
//   设在 `BlockNoteView` 上（它 spread 到 `.bn-root.bn-container` 那个 div，不额外包一层 DOM）；
//   `--paper-bg` **只在非默认纸张时给值**（默认档不给 ⇒ blocknote.css 的 `var(--paper-bg, …)` 兜到现行为）；
//   `blocknote.css` 里是间接引用 ⇒ 调用点不写 `--bn-*`（DESIGN.md 硬约束 ④）。
//   prefs / setPref 同时递给工具条（数据只有这一处来源）。
// - 卡 13.4：`status`（工具条右端状态区：字数 · 保存态）与 `focus`（专注开关）原样透传给工具条；
//   本组件**不持有**专注状态（源头 = ui store，外壳与页头各自订阅）。
// - 卡 14.1：`save`（手动保存）同样原样透传；不传 = 工具条不渲染该按钮
//   （章正文页与参考资料详情页（编辑态）各自注入，草稿态不注入）。
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { PartialBlock } from "@blocknote/core";
import { zh } from "@blocknote/core/locales";
import { useCreateBlockNote } from "@blocknote/react";
import { BlockNoteView } from "@blocknote/ariakit";
import { blocksToPlainMd, isBlockArray } from "@whispering233/ai-editor-shared";
import { useThemeMode } from "../../hooks/use-theme-mode";
import { toWritingCssVars, useWritingPrefs } from "../../hooks/use-writing-prefs";
import { EditorToolbar, type ToolbarFocus, type ToolbarSave } from "./editor-toolbar";
import { createFindReplaceExtension } from "./find-replace";
import { createGhostTextExtension, type GhostTextHandle } from "./inline-suggestion";
import { createAnnotationMarksExtension, type AnnotationMarksHandle } from "./annotation-marks";
import { createEntityMarksExtension, type EntityHoverPayload, type EntityMarksHandle } from "./entity-marks";
import type { AnchorTarget } from "../../lib/annotation-anchor";
import type { EntityMarkTarget } from "../../lib/entity-highlight";
import { clampQuery, isFindShortcut } from "../../lib/find-replace";
import "@blocknote/ariakit/style.css";
import "./blocknote.css";

/**
 * 块数组 JSON 字符串 → 初始块：空串 / 解析失败 / 非块数组 → `undefined`（交给 BlockNote 的默认空段落）。
 *
 * **绝不能返回空数组 `[]`**（真事故：新章「写正文」整页被错误边界接管）：
 * `@blocknote/core` 建文档的写法是 `t.initialContent || [{ type: "paragraph", id: generateID() }]`，
 * 随后立即 `if (!Array.isArray(e) || e.length === 0) throw` —— `[]` 是 truthy，默认段落不会兜底，
 * 紧接着就命中 length === 0 抛错，外层 catch 再包成
 * `Error creating document from blocks passed as \`initialContent\``（已对已装包 0.54.2 源码核实）。
 * 空缺内容（服务端「从未写过」= `""`，或合法但为空的 `"[]"`）必须传 `undefined`。
 */
export function parseBlockContent(content: string): PartialBlock[] | undefined {
  if (content === "") return undefined;
  try {
    const parsed: unknown = JSON.parse(content);
    return isBlockArray(parsed) && parsed.length > 0 ? (parsed as PartialBlock[]) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * 编辑器能力出口（卡 12.6 导入导出用）：markdown ↔ 块的互转只有持有实例的一侧能做
 * （`blocksToMarkdownLossy` / `tryParseMarkdownToBlocks` 都要 pmSchema + 实例），
 * 借此把能力递给页面，让 lib/document-io 保持纯函数（不 import @blocknote）。
 */
export interface DocumentEditorApi {
 /** 块数组 JSON → markdown（库的有损导出；content 空 / 坏数据 → ""） */
  toMarkdown(content: string): string;
 /** markdown → { content: 块数组 JSON, roundTripped: 解析后回写的 md }（导入先解析，回写供往返比对） */
  parseMarkdown(markdown: string): { content: string; roundTripped: string };
 /** 行内补全的装饰层句柄（灰字不进文档：`setText` 只是显示，`Tab` 才落笔） */
  inlineSuggestion: GhostTextHandle;
  /** 批注高亮句柄（页面换章时可直接 set；正常路径用 `annotations` prop） */
  annotations: AnnotationMarksHandle;
  /** 实体高亮句柄（与批注同构；页面正常路径用 `entities` prop） */
  entities: EntityMarksHandle;
}

export interface DocumentEditorProps {
 /** 初始内容（块数组 JSON 字符串；空串 / 空数组 = 空文档）——仅挂载时消费，外部改写请换 key 重挂 */
  initialContent: string;
  /** 内容变化：把 editor.document 序列化为块数组 JSON 字符串交给调用方（保存/自动保存）；
   * 只读预览（`readOnly`）不传——内容不会被改动 */
  onChange?: (content: string) => void;
 /** 纯文本长度变化（码字悬浮面板累计用）：只在文本长度变化时回调（纯格式变更 = 0 不回调）；
   * 传了才计算（参考资料编辑器不传，行为零变化） */
  onTextDelta?: (delta: number) => void;
 /** 实例能力出口：挂载（含换 key 重挂）后回调一次，页面存进 ref/state 供导入导出使用 */
  onReady?: (api: DocumentEditorApi) => void;
 /** 工具条右端状态区（章正文页注入「字数 · 保存态」）；不传 = 该区不渲染（卡 13.4） */
  status?: ReactNode;
 /** 专注模式开关（仅章正文页注入）；不传 = 工具条无专注入口（卡 13.4） */
  focus?: ToolbarFocus;
  /** 手动保存（章正文页 / 参考资料详情页编辑态各自注入）；不传 = 工具条无保存按钮（卡 14.1） */
  save?: ToolbarSave;
  /** 只读预览（章历史抽屉）：锁编辑（`editable={false}`）+ **不渲染写作工具条**；
   * 恢复前的「看一眼旧版」用它，不另写一套 markdown 渲染 */
  readOnly?: boolean;
  /** 行内提议被采纳（`Tab`）：参数 = 落进正文的文本。页面据此**抑制那一笔**的码字增量
   *（章字数照常含它——章字数是事实，码字统计是「作者今天写了多少」） */
  onInlineSuggestionAccepted?: (text: string) => void;
  /** 批注内联高亮的数据（只给 `{ id, quote }`）：装饰层按当前文档现算位置，不改文档
   *（`docs/design/95-annotations.md` §4–§5） */
  annotations?: readonly AnchorTarget[];
  /** 点中批注高亮（页面据此打开抽屉并选中那一行） */
  onAnnotationClick?: (id: string) => void;
  /** 实体高亮数据（只给 `{ id, name, alias? }`）：装饰层按当前文档现算位置，不改文档 */
  entities?: readonly EntityMarkTarget[];
  /** 悬停实体名（离开 = null）；卡片由页面渲染 */
  onEntityHover?: (hover: EntityHoverPayload | null) => void;
  /** 触发过「全部替换」（章节页用它给下一次保存带 `force_snapshot`；参考资料页不传） */
  onReplaceAll?: () => void;
  /** 「全部替换」额外禁用（章节页传 `saving`） */
  replaceDisabled?: boolean;
  /** 查找条开合上报（页面只用它做 `Esc` 三态链的判据，见 97-find-replace §2） */
  onFindOpenChange?: (open: boolean) => void;
}

/** 块数组 → 纯文本长度（码字增量的唯一口径，与保存/导出共用 shared 投影） */
function plainLength(blocks: unknown): number {
  return blocksToPlainMd(blocks).length;
}

export function DocumentEditor({
  initialContent,
  onChange,
  onTextDelta,
  onReady,
  status,
  focus,
  save,
  readOnly = false,
  onInlineSuggestionAccepted,
  annotations,
  onAnnotationClick,
  entities,
  onEntityHover,
  onReplaceAll,
  replaceDisabled = false,
  onFindOpenChange,
}: DocumentEditorProps) {
  const theme = useThemeMode();
  const { prefs, setPref } = useWritingPrefs();
  // UI 语言 = 中文（项目语言恒 zh，页头「语言: zh」）：不传 dictionary 时 placeholder / 斜杠菜单 /
  // 工具栏走 @blocknote/core 的英文默认。边界：本仓无 i18n 切换，将来引入多语言时这里改成按项目语言选择。
  // 行内补全的装饰层：一个编辑器实例一个（重挂 = 新实例 ⇒ 句柄跟着换）
  const ghost = useMemo(() => createGhostTextExtension(), []);
  // 批注高亮：同一实例一个句柄（重挂 = 新实例 ⇒ 跟随新编辑器）
  const annotationMarks = useMemo(() => createAnnotationMarksExtension(), []);
  // 实体高亮：同一实例一个句柄（与批注层并存，互不抢点击）
  const entityMarks = useMemo(() => createEntityMarksExtension(), []);
  // 查找 / 替换：同一实例一个句柄（不落文档；关条即清装饰）
  const find = useMemo(() => createFindReplaceExtension(), []);
  // 查找条开合（本组件持有：`Mod+F` 只在这里监听，工具条只负责显示）
  const [findOpen, setFindOpen] = useState(false);
  const [findFocusSeq, setFindFocusSeq] = useState(0);
  const [findSeed, setFindSeed] = useState("");
  const editor = useCreateBlockNote({
    initialContent: parseBlockContent(initialContent),
    dictionary: zh,
    extensions: [ghost.extension, annotationMarks.extension, entityMarks.extension, find.extension],
  });

  // 码字增量基线（仅传 onTextDelta 时维护）：挂载时从初始内容取，之后每次 onChange 前移
  const plainLengthRef = useRef<number | null>(null);
  if (plainLengthRef.current === null && onTextDelta !== undefined) {
    plainLengthRef.current = plainLength(parseBlockContent(initialContent));
  }

  // 能力出口（随实例变化：换 key 重挂 = 新实例）。onReady 只在 effect 里回调，避免渲染期改父组件状态
  const api = useMemo<DocumentEditorApi>(
    () => ({
      toMarkdown: (content) => {
        const blocks = parseBlockContent(content);
        return blocks === undefined ? "" : editor.blocksToMarkdownLossy(blocks);
      },
      parseMarkdown: (markdown) => {
        const blocks = editor.tryParseMarkdownToBlocks(markdown);
        return { content: JSON.stringify(blocks), roundTripped: editor.blocksToMarkdownLossy(blocks) };
      },
      inlineSuggestion: ghost.handle,
      annotations: annotationMarks.handle,
      entities: entityMarks.handle,
    }),
    [editor, ghost, annotationMarks, entityMarks],
  );
  useEffect(() => {
    onReady?.(api);
  }, [api, onReady]);
  // 采纳通知（页面据此抑制码字增量）：订阅随回调变化重建
  useEffect(
    () => ghost.handle.onAccept((text) => onInlineSuggestionAccepted?.(text)),
    [ghost, onInlineSuggestionAccepted],
  );
  // 批注数据变化 → 重算装饰（只影响显示层）
  useEffect(() => {
    annotationMarks.handle.set(annotations ?? []);
  }, [annotationMarks, annotations]);
  // 点高亮 → 页面回调
  useEffect(() => {
    if (onAnnotationClick === undefined) return;
    return annotationMarks.handle.onClick(onAnnotationClick);
  }, [annotationMarks, onAnnotationClick]);
  // 实体名录变化 → 重算装饰（只影响显示层；空名录 = 全部清除）
  useEffect(() => {
    entityMarks.handle.set(entities ?? []);
  }, [entityMarks, entities]);
  // 悬停实体名 → 页面回调（卡片在页面层，装饰层不渲染 React）
  useEffect(() => {
    if (onEntityHover === undefined) return;
    return entityMarks.handle.onHover(onEntityHover);
  }, [entityMarks, onEntityHover]);

  // 查找条开关上报（页面用它做 Esc 三态链的第一档）
  useEffect(() => {
    onFindOpenChange?.(findOpen);
  }, [findOpen, onFindOpenChange]);
  useEffect(() => () => onFindOpenChange?.(false), [onFindOpenChange]);

  /** 打开时的带入文本：编辑器有选区、单块内、不超上限（跨块不取——匹配粒度就是块内） */
  function selectionSeed(): string {
    const { from, to } = editor.prosemirrorView.state.selection;
    if (from === to) return "";
    const text = editor.prosemirrorView.state.doc.textBetween(from, to, "\n");
    return text.includes("\n") ? "" : clampQuery(text);
  }

  const openFind = useCallback(() => {
    setFindSeed(selectionSeed());
    setFindOpen(true);
    setFindFocusSeq((seq) => seq + 1);
  }, [editor]);

  const closeFind = useCallback(() => {
    setFindOpen(false);
    editor.prosemirrorView.focus(); // 焦点还给正文（不退专注，那条由页面判）
  }, [editor]);

  // `Mod+F`：**只在编辑器内接管**（判据单源 = lib/find-replace 的 isFindShortcut；
  // 其余位置放行浏览器原生查找——调试页 text-block 靠它）。IME 组合期间不抢键。
  useEffect(() => {
    if (readOnly) return;
    function onKeyDown(event: KeyboardEvent): void {
      if (event.isComposing) return;
      const target = event.target instanceof Element ? event.target : null;
      if (!isFindShortcut({
        key: event.key,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        altKey: event.altKey,
        shiftKey: event.shiftKey,
        target,
      })) {
        return;
      }
      event.preventDefault();
      openFind();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [readOnly, openFind]);

  // 查找条开着时的 `Esc`：关条 + 焦点还正文。捕获阶段注册，且页面侧只**消费**不处理
  //（ChapterEditor 看到 `findOpen` 就 preventDefault 后退出，不退专注）⇒ 两边谁先跑都不会错。
  useEffect(() => {
    if (!findOpen) return;
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key !== "Escape") return;
      event.preventDefault();
      closeFind();
    }
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [findOpen, closeFind]);

  return (
    <BlockNoteView
      editor={editor}
      theme={theme}
      editable={!readOnly}
      style={toWritingCssVars(prefs)}
      /* 属性值的约定：data-writing-paper 直接用纹理档名（none/ruled/grid，档位表是唯一定义处）；
         data-writing-indent 是开关（on/off）——两串都要与 blocknote.css 的属性选择器逐字对应。 */
      data-writing-paper={prefs.paperTexture}
      data-writing-indent={prefs.indent ? "on" : "off"}
      onChange={(next) => {
        if (onTextDelta !== undefined && plainLengthRef.current !== null) {
          const length = plainLength(next.document);
          const delta = length - plainLengthRef.current;
          plainLengthRef.current = length;
          if (delta !== 0) onTextDelta(delta);
        }
        onChange?.(JSON.stringify(next.document));
      }}
    >
      {!readOnly && (
        <EditorToolbar
          prefs={prefs}
          setPref={setPref}
          status={status}
          focus={focus}
          save={save}
          find={{
            handle: find.handle,
            open: findOpen,
            focusSeq: findFocusSeq,
            initialQuery: findSeed,
            onReplacedAll: onReplaceAll,
            replaceDisabled,
            onOpen: openFind,
            onClose: closeFind,
          }}
        />
      )}
    </BlockNoteView>
  );
}
