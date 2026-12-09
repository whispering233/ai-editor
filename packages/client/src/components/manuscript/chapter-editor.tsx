// 章正文编辑面板（无路由）：由写作页 `pages/Writing.tsx` 挂载。契约：docs/api/110-api-manuscript.md
// （GET/PUT 端点）、docs/ui/DESIGN.md §Colors「块编辑器（--bn-*）」、§Layout「中栏页头结构 → 页头常驻」「工作台子栏页头」。
// 设计语义见 design/10-data-model.md §13。
//
// 面板只接 props（大纲树 / 章 id / 上一/下一章的目标路径前缀），不读路由参数——换章重挂由调用方负责
// （`key={chapterId}`）。数据：GET /manuscript/:chapterId（正文 + 版本戳 base + charCount）；标题与上下章取自
// 传入的大纲树（store 已缓存时不再请求）；字数取自正文端点的 `charCount`（不是大纲的 `metadata.textLength`），
// 故调用方不带 with_metadata。
// 保存：**自动保存**——编辑器内容变化 → 空闲 1500ms 落盘（lib/manuscript 的 createAutosave），
// 卸载 / 切路由前 flush（useEffect cleanup）；保存失败必须可见（顶部错误条 + 重试，不静默）。
// 组件已卸载时（切章那一刻）错误条与冲突框都无处呈现 ⇒ 改走全局 toast（`unmountedRef` 门）。
// 手动「保存」（卡 14.1）：工具条右端按钮**恒发一次 PUT**（即使无待存内容也重发，保证点击必有
// 可见反应）——是用户侧保底入口，**不是**关页面/退出桌面版的自动兜底（见 `docs/design/backlog.md`「崩溃 / 断电 / 强杀仍会丢最后一段输入」）。
// Ctrl/Cmd + S（契约 DESIGN.md §设置页「快捷键」区）：与本页「保存」同语义（`saveNow`，串行化在途保存），
// 快捷键只做保存（不生成存档、不推云端；链路见 lib/save-shortcut）。
// 冲突（409 DOCUMENT_STALE）：对话框二选一——「重新加载（丢弃本地）」重拉服务端版本并换 key 重挂
// 编辑器，「覆盖保存」重发且**不带 base_updated_at**（服务端据此跳过冲突检查）。
// 章节不存在 / 已软删（404 OUTLINE_NODE_NOT_FOUND）→ 页面 404 态（写法同 OutlineDetail）。
// 导入导出（卡 12.6；2026-11 补单章 TXT，契约 docs/api/110-api-manuscript.md「导入导出（无端点）」）：纯客户端——导出 md（**先确认有损**）
// / 块 JSON（无损）/ 纯文本 TXT（两种排版，**不弹确认框**），导入 md（往返比对，有损时必须用户确认后才覆盖）/ 块 JSON（浅校验失败即可见错误）。
// 判定与文件名规则在 lib/document-io（node 可测）；对话框与下载走既有全局 confirm / 临时 <a download>。
// TXT 取编辑器最新块 JSON（`latestRef`，**含未保存改动**），排版 / 文件名复用整本 TXT 的 shared 函数。
// 导入落地必须换 key 重挂编辑器（BlockNote 非受控），再把新内容交给自动保存落盘。
// 样式纪律：颜色只走 token / 语义变量；块编辑器的改色只在 components/blocknote/blocknote.css。
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  API_BASE_PATH,
  INLINE_SUGGESTION_FIRST_TOKEN_MS,
  INLINE_SUGGESTION_IDLE_MS,
  type EntityDirectoryItem,
  type NovelTxtLayout,
  type OutlineTree,
} from "@whispering233/ai-editor-shared";
import { Button, Dropdown, Popover, Switch } from "antd";
import {
  ArrowLeftOutlined,
  ArrowRightOutlined,
  ExportOutlined,
  HighlightOutlined,
  HistoryOutlined,
  ImportOutlined,
  ThunderboltOutlined,
  ControlOutlined,
  EllipsisOutlined,
} from "@ant-design/icons";
import { PanelHeader } from "@/components/ui/panel-header";
import { SaveStatus, type SaveState } from "@/components/ui/save-status";
import { setUnsavedChanges } from "@/lib/unsaved-changes";
import {
  DocumentEditor,
  type DocumentEditorApi,
} from "../blocknote/document-editor";
import { ChapterHistoryDrawer } from "./chapter-history-drawer";
import { AnnotationDrawer } from "./annotation-drawer";
import { EntityHoverCard } from "./entity-hover-card";
import type { EntityHoverPayload } from "../blocknote/entity-marks";
import { ENTITY_HOVER_CLOSE_GRACE_MS, ENTITY_HOVER_OPEN_DELAY_MS } from "../../lib/entity-card";
import { quoteExistsInText, type AnchorTarget } from "../../lib/annotation-anchor";
import { useAnnotations } from "../../hooks/use-annotations";
import { useElementWidth } from "../../hooks/use-element-width";
import { chapterHeaderDensity } from "../../lib/chapter-header";
import { useEntityHighlightPrefs } from "../../hooks/use-entity-highlight-prefs";
import { toEntityMarkTargets } from "../../lib/entity-highlight";
import {
  ANNOTATION_REVIEW_MESSAGE,
  annotationRows as toAnnotationRows,
} from "../../lib/annotation-review";
import { documentJsonToPlainText } from "../../lib/document-io";
import { ManuscriptLoadFailure, ManuscriptMissing } from "../blocknote/manuscript-states";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ApiError, getManuscript, saveManuscript } from "../../lib/api";
import {
  AUTOSAVE_DELAY_MS,
  chapterNeighbors,
  createAutosave,
  detachedSaveFailureMessage,
  formatTextLength,
  hasVisibleOverlay,
  manuscriptErrorAction,
  type ManuscriptErrorAction,
} from "../../lib/manuscript";
import {
  chapterTxtLabel,
  downloadTextFile,
  exportDocumentJson,
  exportDocumentMarkdown,
  exportDocumentTxt,
  MARKDOWN_LOSSY_NOTICE,
  markdownImportConfirmMessage,
  planDocumentImport,
  readTextFile,
} from "../../lib/document-io";
import { findNode, numberOutline } from "../../lib/outline-tree";
import { useSaveShortcut } from "../../lib/save-shortcut";
import { skeletonClass } from "../../lib/styles";
import { ErrorBanner } from "@/components/ui/error-banner";
import { canRequestChapterSummary, CHAPTER_SUMMARY_MESSAGE } from "../../lib/writing-summary";
import { navigate } from "../../hooks/use-route";
import { useChatStore } from "../../stores/chat";
import { fetchSSE } from "../../hooks/use-sse";
import {
  acceptableSuggestion,
  buildInlineSuggestionBody,
  consumeAcceptance,
  createSuggestionAccumulator,
  isInlineSuggestionTrigger,
  shouldAutoTrigger,
  textDeltaOfFrame,
} from "../../lib/inline-suggestion";
import { useInlineSuggestionPrefs } from "../../hooks/use-inline-suggestion-prefs";
import { useProjectStore } from "../../stores/project";
import { useWritingSessionStore } from "../../stores/writing-session";
import { useUiStore } from "../../stores/ui";
import { cn } from "../../lib/utils";

/** 加载失败形态（错误码 + 文案）：正文端点的加载/保存两条路径共用 */
interface LoadFailure {
  code: string;
  message: string;
}

/** ApiError → { code, message }（网络层失败归为 CLIENT_NETWORK_ERROR） */
function toLoadFailure(err: unknown): LoadFailure {
  return err instanceof ApiError
    ? { code: err.code, message: err.message }
    : { code: "CLIENT_NETWORK_ERROR", message: "网络请求失败" };
}

export interface ChapterEditorProps {
  /** 当前项目的大纲树（标题与上下章来源）；null = 未加载/加载失败 */
  outline: OutlineTree | null;
  /** 章节点 id（路由已解析） */
  chapterId: string;
  /** 上一/下一章链接的路由前缀（写作页 = `#/writing/:id`） */
  basePath: "/writing";
  /** 保存成功（自动 / 手动 / 409 覆盖）后回调：写作页据此不可变补丁 store 的章统计（不重拉大纲） */
  onSaved?: (info: { charCount: number; updatedAt: string }) => void;
  /** 页头标题行最左的前置元素（左栏收起时 = 卷章导航栏展开钮），透传给 `PanelHeader` 的 `leading` */
  headerLeading?: ReactNode;
  /** 追加到页头操作组末尾的元素（右栏可见时 = 右侧详情收起钮），透传给 `PanelHeader` 的 `actions` */
  headerActions?: ReactNode;
  /** 实体名录（写作页页面层加载；只用于正文高亮，空 = 不画） */
  entityDirectory?: readonly EntityDirectoryItem[];
}

/** 导出菜单四项（宽列下拉与窄列「更多」的子菜单共用同一份；`key` 同时进 handleExportKey） */
const EXPORT_MENU_ITEMS = [
  { key: "json", label: "导出块 JSON（无损）" },
  { key: "markdown", label: "导出 markdown（有损）" },
  { key: "txt-preserve", label: "导出纯文本（保真）" },
  { key: "txt-webnovel", label: "导出纯文本（网文排版）" },
];

export function ChapterEditor({
  outline,
  chapterId,
  basePath,
  onSaved,
  headerLeading,
  headerActions,
  entityDirectory,
}: ChapterEditorProps) {
  // 正文：content 为 null = 尚未取到（加载中 / 加载失败）；loadError 非 null = 加载失败（码 + 文案）
  const [content, setContent] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<LoadFailure | null>(null);
  const [charCount, setCharCount] = useState(0);
  // 编辑器重挂信号（BlockNote 非受控：重新加载 / 丢弃本地改动后必须换 key 重挂）
  const [editorEpoch, setEditorEpoch] = useState(0);
  // 导入导出的入口（卡 12.6）：md 互转要有编辑器实例 → 实例就绪后回调拿到能力出口；null = 编辑器未挂载
  const [editorApi, setEditorApi] = useState<DocumentEditorApi | null>(null);
  /** 隐藏的文件选择框（导入入口；桌面形态不加原生能力，同一套 <input type="file">） */
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  /** 保存态（四态单源 = components/ui/save-status）：`pending` = 有输入未落盘（自动保存防抖期间） */
  const [saveState, setSaveState] = useState<SaveState>("idle");
  // 浏览器形态的关窗 / 刷新提示（`lib/unsaved-changes.ts`）：防抖中与提交中都算未落盘。
  // 章正文不在 `useUnsavedGuard` 的注册者里（它有自动保存与自己的冲突框），必须单独上报。
  const unsavedForUnload = saveState === "pending" || saveState === "saving";
  useEffect(() => {
    setUnsavedChanges("chapter", unsavedForUnload);
  }, [unsavedForUnload]);
  useEffect(() => () => setUnsavedChanges("chapter", false), []);
  /** 最近一次保存**完成**的本地时刻（卡 13.6）：瞬态，不持久化；null = 本页尚未保存过（无时间戳） */
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [conflictOpen, setConflictOpen] = useState(false);
  /** 历史抽屉（C2）：打开时抽屉自己把右栏临时收起（见 chapter-history-drawer.tsx） */
  const [historyOpen, setHistoryOpen] = useState(false);
  /** 批注抽屉：打开时同样把右栏临时收起（抽屉内部处理） */
  const [annotationOpen, setAnnotationOpen] = useState(false);
  /** 查找条开合（编辑器上报）：`Esc` 三态链的第一档——条开着时只关条、不退专注 */
  const [findOpen, setFindOpen] = useState(false);
  /** 本轮「审这一章」是否由本页发起（判定 details 帧归属 + 按钮 loading；流结束即复位） */
  const [reviewRequested, setReviewRequested] = useState(false);
  /** 抽屉里选中的批注（点正文高亮或点行都会置位；关抽屉即清空） */
  const [selectedAnnotationId, setSelectedAnnotationId] = useState<string | null>(null);
  // 专注模式（卡 13.4）：**瞬态**全局标志（不持久化，路由变化由 MainPanel 的守卫归零）
  const focusMode = useUiStore((s) => s.focusMode);
  const setFocusMode = useUiStore((s) => s.setFocusMode);
  // 码字悬浮面板（会话累计）：当前项目 id + 变更记入口；数字只在客户端内存
  const projectId = useProjectStore((s) => s.config?.id ?? null);
  const recordDelta = useWritingSessionStore((s) => s.recordDelta);
  // 「回填本章摘要」（C2）：一条普通用户消息 + 本次发送的 focus_node_id（照练习页既有姿势）
  const sendMessage = useChatStore((s) => s.sendMessage);
  const requestFocusInput = useChatStore((s) => s.requestFocusInput);
  // 生成中：`sendMessage` 在 streaming 时直接 return（无任何可见反馈）⇒ 按钮必须同时禁点
  const streaming = useChatStore((s) => s.streaming);

  /** 版本戳基准（保存时回传 base_updated_at）；null = 服务端从未写过 */
  const baseRef = useRef<string | null>(null);
  /** 编辑器最新内容——覆盖保存 / 重试 / 卸载 flush 都取它，避免闭包里的旧值 */
  const latestRef = useRef<string | null>(null);


  // ============ 批注面（docs/design/95-annotations.md §4–§5） ============
  // 列表 / 三态 / 刷新信号（`submit_annotations` 的 details 帧）都在 hook 里；组件只管渲染两处：
  // 页头徽标与抽屉。位置是派生值：装饰层按当前文档现算，抽屉的 orphan 分组按同一份正文判定。
  const reviewing = reviewRequested && streaming;
  useEffect(() => {
    if (!streaming) setReviewRequested(false); // 流结束（成功 / 失败 / 中止）都复位
  }, [streaming]);
  const annotations = useAnnotations(chapterId, reviewing);
  // 实体高亮（96）：名录来自写作页页面层；开关关闭时传空数组（装饰层清空；不发请求由页面 hook 负责）
  const { prefs: entityHighlightPrefs, setPref: setEntityHighlightPref } = useEntityHighlightPrefs();
  const entityMarkTargets = useMemo(
    () => toEntityMarkTargets(entityDirectory ?? []),
    [entityDirectory],
  );
  const visibleEntityMarkTargets = useMemo(
    () => (entityHighlightPrefs.enabled ? entityMarkTargets : []),
    [entityHighlightPrefs.enabled, entityMarkTargets],
  );

  /** 实体悬停（96）：打开延迟 / 关闭宽限都在页面层；卡片本身只负责渲染与鼠标进入取消 */
  const [entityHover, setEntityHover] = useState<{ id: string; rect: DOMRect } | null>(null);
  const entityHoverTimers = useRef<{
    open: ReturnType<typeof setTimeout> | null;
    close: ReturnType<typeof setTimeout> | null;
  }>({ open: null, close: null });
  const closeEntityHover = useCallback(() => {
    if (entityHoverTimers.current.open !== null) clearTimeout(entityHoverTimers.current.open);
    if (entityHoverTimers.current.close !== null) clearTimeout(entityHoverTimers.current.close);
    entityHoverTimers.current = { open: null, close: null };
    setEntityHover(null);
  }, []);
  const handleEntityHover = useCallback(
    (hover: EntityHoverPayload | null) => {
      if (entityHoverTimers.current.open !== null) clearTimeout(entityHoverTimers.current.open);
      if (entityHoverTimers.current.close !== null) clearTimeout(entityHoverTimers.current.close);
      entityHoverTimers.current = { open: null, close: null };
      if (hover === null) {
        entityHoverTimers.current.close = setTimeout(closeEntityHover, ENTITY_HOVER_CLOSE_GRACE_MS);
        return;
      }
      entityHoverTimers.current.open = setTimeout(
        () => setEntityHover(hover),
        ENTITY_HOVER_OPEN_DELAY_MS,
      );
    },
    [closeEntityHover],
  );
  const cancelEntityHoverClose = useCallback(() => {
    if (entityHoverTimers.current.close !== null) clearTimeout(entityHoverTimers.current.close);
    entityHoverTimers.current.close = null;
  }, []);
  const scheduleEntityHoverClose = useCallback(() => {
    if (entityHoverTimers.current.close !== null) clearTimeout(entityHoverTimers.current.close);
    entityHoverTimers.current.close = setTimeout(
      () => setEntityHover(null),
      ENTITY_HOVER_CLOSE_GRACE_MS,
    );
  }, []);
  const hoveredEntity = useMemo(() => {
    if (entityHover === null) return null;
    return (entityDirectory ?? []).find((item) => item.id === entityHover.id) ?? null;
  }, [entityDirectory, entityHover]);

  // 关开关 / 滚动 / 缩放 / 卸载都要收掉卡片与定时器（卡片是 fixed，滚动后会脱锚）
  useEffect(() => {
    if (!entityHighlightPrefs.enabled) closeEntityHover();
  }, [entityHighlightPrefs.enabled, closeEntityHover]);
  useEffect(() => {
    if (entityHover === null) return;
    const close = () => closeEntityHover();
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [entityHover, closeEntityHover]);
  useEffect(() => () => {
    if (entityHoverTimers.current.open !== null) clearTimeout(entityHoverTimers.current.open);
    if (entityHoverTimers.current.close !== null) clearTimeout(entityHoverTimers.current.close);
  }, []);
  /** 抽屉的 orphan 判定基准 = 当前正文（保存后 `charCount` 变化会重算，打字期间不逐键重算） */
  const annotationPlainText = useMemo(
    () => documentJsonToPlainText(latestRef.current ?? content ?? ""),
    // 打字期间不逐键重算：`charCount` 只在保存后变化，那时才重新判定 orphan
    [content, charCount],
  );
  const annotationRows = useMemo(() => {
    const orphanIds = annotations.items
      .filter((item) => !quoteExistsInText(annotationPlainText, item.quote))
      .map((item) => item.id);
    return toAnnotationRows(annotations.items, orphanIds);
  }, [annotations.items, annotationPlainText]);
  const annotationTargets = useMemo<AnchorTarget[]>(
    () => annotations.items.map((item) => ({ id: item.id, quote: item.quote })),
    [annotations.items],
  );
  const annotationRootRef = useRef<HTMLElement | null>(null);
  /** 正文列可用宽（页头折叠判据；与卷章栏瞬态让位共用同一把尺子）= section 内容宽 */
  const [sectionWidthRef, sectionWidth] = useElementWidth<HTMLElement>();
  const headerDensity = chapterHeaderDensity(sectionWidth);
  /** 页头动作的统一禁用判据（宽列按钮与窄列「更多」菜单共用，禁止两处各算） */
  const actionsState = {
    canImport: editorApi !== null,
    canExport: editorApi !== null,
    canSummary: !streaming && canRequestChapterSummary(charCount),
    canHistory: content !== null,
  };
  /** 同一个 section 节点要喂两个 ref（批注定位 + 宽度测量） */
  const onSectionRef = useCallback(
    (node: HTMLElement | null) => {
      annotationRootRef.current = node;
      sectionWidthRef(node);
    },
    [sectionWidthRef],
  );

  /** 点抽屉行 / 点高亮：定位到正文那一段（orphan 没有位置 ⇒ 只开抽屉，不跳） */
  const focusAnnotation = useCallback((id: string): void => {
    setAnnotationOpen(true);
    setSelectedAnnotationId(id); // 抽屉里选中该行（点高亮与点行同一条路径）
    const element = annotationRootRef.current?.querySelector(`[data-annotation-id="${id}"]`);
    if (element === null || element === undefined) return;
    element.scrollIntoView({ block: "center", behavior: "smooth" });
    element.classList.add("annotation-mark-flash");
    window.setTimeout(() => element.classList.remove("annotation-mark-flash"), 1200);
  }, []);

  /** 发一轮「审这一章」：普通用户消息 + 本轮 `context.annotation_review`（不新增端点 / 通道） */
  function requestAnnotationReview(): void {
    if (streaming) return;
    sendMessage(ANNOTATION_REVIEW_MESSAGE, { annotation_review: { chapter_id: chapterId } });
    // `sendMessage` 在历史加载中 / 预览态会**静默 return**：只有真的开流了才置「审稿中」，
    // 否则标记会滞留到下一轮无关对话（那一轮会被误判成本章的审稿）
    if (useChatStore.getState().streaming) setReviewRequested(true);
    requestFocusInput();
  }

  /** 组件是否已走（切章 = 换 key 重挂）：失败分支据此判断错误还能不能由本组件呈现 */
  const unmountedRef = useRef(false);
  /** 行内补全：在途流的 abort（切章 / 卸载 / 关开关都要撤销）、流身份序号、以及「这一笔是采纳」标记 */
  const suggestionAbortRef = useRef<(() => void) | null>(null);
  const suggestionSeqRef = useRef(0);
  /** 采纳进正文但**不计入码字**的字数（按长度记账，扛得住一笔被拆成多笔增量） */
  const suppressRemainingRef = useRef(0);
  /** 自动触发的两个标尺：上次自动的时刻 / 上一次自动时的光标位置（「同一位置只自动一次」） */
  const firstTokenTimerRef = useRef<number | null>(null);
  const lastAutoAtRef = useRef(0);
  const lastAutoPosRef = useRef(-1);
  const { prefs: suggestionPrefs, setPref: setSuggestionPref } = useInlineSuggestionPrefs();

  const node = outline === null ? null : findNode(outline.children, chapterId);
  const chapterTitle = node !== null && node.type === "chapter" ? node.title : null;
  const neighbors = useMemo(() => chapterNeighbors(outline, chapterId), [outline, chapterId]);
  /** 章号徽标（`第M章`，展示口径编号 = 大纲页徽标同源）；大纲未加载 / 编号取不到 → null */
  const chapterLabel = useMemo(
    () => numberOutline(outline).labels.get(chapterId) ?? null,
    [outline, chapterId],
  );

  /** 拉取正文（首拉 / 重新加载）；失败按错误码分流（404 → 页面 404 态，其余 → 加载失败 + 重试） */
  async function load(): Promise<void> {
    try {
      const res = await getManuscript(chapterId);
      baseRef.current = res.updatedAt;
      latestRef.current = res.content;
      setContent(res.content);
      setCharCount(res.charCount);
      setLoadError(null);
      setSaveError(null);
      setSaveState("idle");
      setSavedAt(null); // 重新加载（含切章重挂）后不显示旧时间戳
      setEditorEpoch((epoch) => epoch + 1);
    } catch (err) {
      setLoadError(toLoadFailure(err));
    }
  }

  useEffect(() => {
    void load();
    // 只随 chapterId 重拉：换章 = 调用方换 key 重挂（effect 顺带覆盖 StrictMode 的重复挂载）
  }, [chapterId]);

  /**
   * 组件已卸载后的保存失败：错误条 / 冲突框随组件一起没了（切章那一刻最后几段会静默丢失）
   * ⇒ 唯一还在场的通道是 toast（`FeedbackHost` 挂在 AppShell 根部，不随路由卸载）。
   * 提示与不提（`missing`）的判定全在 `detachedSaveFailureMessage` 里：`null` = 不提示，调用点不做映射，
   * 免得「冲突被当成普通失败」这类分流错误只报一句普通失败。
   */
  function reportDetachedSaveFailure(action: ManuscriptErrorAction): void {
    const message = detachedSaveFailureMessage({ label: chapterLabel ?? chapterTitle, action });
    if (message === null) return;
    useUiStore.getState().showToast(message, "error", "save");
  }

  /**
   * 提交保存（自动保存落盘 / 错误条重试 / 覆盖保存三处共用）：
   * - `force` = 覆盖保存：**不带 base_updated_at**（服务端跳过冲突检查）
   * - base 为 null（本章从未写过）时同样不带：契约的 base_updated_at 无法表达「期望 null」，
   *   且此时不存在可被覆盖的他人写入
   * 返回值 = 本次是否保存成功（`false` 供 Ctrl+S 判定不生成备份；自动保存/重试忽略它）
   */
  async function saveContent(
    text: string,
    options: { force?: boolean; forceSnapshot?: boolean } = {},
  ): Promise<boolean> {
    setSaveState("saving");
    const base = options.force === true ? null : baseRef.current;
    try {
      const res = await saveManuscript(chapterId, {
        content: text,
        ...(base !== null ? { baseUpdatedAt: base } : {}),
        // 一次性：只服务「全部替换」那一次覆盖（服务端内容未变 / 409 不压，见 api 文档）
        ...(options.forceSnapshot === true ? { forceSnapshot: true } : {}),
      });
      baseRef.current = res.updatedAt; // 本地基准前移（后续保存以新版本戳比对）
      setCharCount(res.charCount);
      setSaveError(null);
      // 请求在途时可能又输入了（`handleChange` 已置 pending）⇒ 只有「本次提交的文本仍是最新」才转
      // `saved`，否则保留 `pending`：慢网下不得出现「有未落盘输入却显示已保存」
      setSaveState(latestRef.current === text ? "saved" : "pending");
      setSavedAt(new Date()); // 「已保存 · HH:MM」的时刻基准 = 这次保存**完成**的时刻（无条件）
      onSaved?.({ charCount: res.charCount, updatedAt: res.updatedAt });
      return true;
    } catch (err) {
      const failure = toLoadFailure(err);
      const action = manuscriptErrorAction(failure.code);
      // 卸载后的 flush（切章 / 切路由）：组件内的错误条与冲突框都不会出现 ⇒ 不写组件 state，改走 toast
      if (unmountedRef.current) {
        reportDetachedSaveFailure(action);
        return false;
      }
      setSaveState("idle");
      switch (action) {
        case "conflict":
          // 另一标签页/窗口写过：交给对话框二选一，不静默覆盖也不静默丢弃
          setConflictOpen(true);
          break;
        case "missing":
          // 章已不存在/已软删：正文无从保存 → 落到页面 404 态
          setContent(null);
          setLoadError(failure);
          break;
        default:
          setSaveError(failure.message);
      }
      return false; // 保存失败（含 409 冲突）：Ctrl+S 据此不生成备份
    }
  }

  // 在途保存链（工具条「保存」/ Ctrl+S 共用）：撞上在途保存时排在它之后——
  // 并发 PUT 会携同一个版本戳 → 第二个吃 409 冲突框（saveContent 自身不 reject，链不会断）
  const saveChainRef = useRef<Promise<unknown>>(Promise.resolve());

  /** 立即保存最新内容（工具条「保存」/ Ctrl+S）：串行化在途保存；
   * 结果透传 `false`（保存失败）——Ctrl+S 据此不生成备份 */
  function saveNow(): Promise<void | boolean> {
    const run = saveChainRef.current.then(async () => {
      const ok = await saveContent(latestRef.current ?? "");
      // 手动保存（按钮 / Ctrl+S）必给可见反馈：toast 用 save 同槽位 key（同 key 替换、不叠加）
      if (ok === true) useUiStore.getState().showToast("已保存", "success", "save");
      return ok;
    });
    saveChainRef.current = run;
    return run;
  }

  // 自动保存调度器（跨渲染稳定；save 实现经 ref 取最新闭包，避免持有首帧状态）
  const saveRef = useRef(saveContent);
  useEffect(() => {
    saveRef.current = saveContent;
  });
  /** 「全部替换」待留档标志：读到即清除（一次性）；服务端在内容未变 / 409 时不压 */
  const forceSnapshotRef = useRef(false);
  const autosave = useMemo(
    () =>
      createAutosave({
        delayMs: AUTOSAVE_DELAY_MS,
        // 自动保存不关心保存结果（失败由页面错误 UI 呈现）→ 归一成 void 给调度器
        save: async (text) => {
          const forceSnapshot = forceSnapshotRef.current;
          forceSnapshotRef.current = false;
          await saveRef.current(text, { forceSnapshot });
        },
      }),
    [],
  );

  // 卸载 / 切路由前 flush：在途内容立刻落盘，不依赖组件存活（cleanup 内不 await）
  // 卸载标志必须在这个 effect 的 cleanup 里、且先于 flush 置位——拆到另一个 effect 会因 cleanup 顺序
  // 让 flush 先跑（标志还是 false），失败仍落到已卸载组件的 state。
  // `unmountedRef` 的生命周期完全挂在这一个 effect 上（deps = `[autosave]`，即一次挂载跑一次）：
  // 将来若给 deps 加东西，cleanup 会在组件仍挂载时跑，卸载判定随之失效（挂载中的失败被误当分离态）。
  useEffect(() => {
    unmountedRef.current = false; // StrictMode 开：每次 setup 复位，否则 dev 下 ref 恒 true
    return () => {
      unmountedRef.current = true;
      void autosave.flush();
    };
  }, [autosave]);

  // Ctrl/Cmd + S（契约 DESIGN.md §设置页「快捷键」区）：与工具条「保存」同语义——恒发一次 PUT
  //（不先 flush：会双发），在途保存由 saveNow 串行化；返回 Promise 让快捷键等本次保存落定。
  useSaveShortcut(() => saveNow(), content !== null);

  // Esc 优先级链（三态，契约 = DESIGN.md `inline-suggestion`「Esc 优先级」与
  // 97-find-replace §2）：**查找条 > 灰字 > 专注**——前两档只消费本次 Esc，不退专注。
  // - **捕获阶段**监听：开层守卫必须先于浮层自己的关闭动作看到 DOM——antd/ariakit 的 Esc 在冒泡阶段，
  //   而 React 离散事件会同步刷 DOM ⇒ 等冒泡到 window 时下拉已经关了，守卫就形同虚设。
  // - 有可见浮层在场 ⇒ 这次 Esc 归它（否则「关写作设置下拉」会顺手把专注模式也退掉）。
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key !== "Escape") return;
      // 第一档：查找条开着 → 只消费本次 Esc（关条由编辑器自己的监听器做），不退专注
      if (findOpen) {
        event.preventDefault();
        return;
      }
      if (!focusMode) return;
      // 第二档：有灰字时 Esc 只忽略灰字（判据与编辑器插件共用同一个纯函数，见 inline-suggestion）
      if (hasVisibleOverlay()) return;
      setFocusMode(false);
    }
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [findOpen, focusMode, setFocusMode]);

  /** 编辑器内容变化：记录最新内容 + 排入自动保存 + 状态置 `pending`（输入即「编辑中…」，不谎报已保存） */
  function handleChange(text: string): void {
    latestRef.current = text;
    setSaveState("pending");
    autosave.schedule(text);
  }

  /** 冲突「重新加载（丢弃本地）」：丢弃待存内容 → 重拉服务端版本（load 内换 key 重挂编辑器） */
  async function discardLocalAndReload(): Promise<void> {
    setConflictOpen(false);
    autosave.reset();
    await load();
  }

  /** 冲突「覆盖保存」：以本地最新内容重发（不带 base_updated_at） */
  async function overwriteRemote(): Promise<void> {
    setConflictOpen(false);
    await saveContent(latestRef.current ?? "", { force: true });
  }

  /**
   * 历史恢复成功（C2）：服务端已把目标内容写进库 ⇒ 本地不再发第二次请求——
   * 前移版本戳 + 换 key 重挂编辑器（BlockNote 非受控）⇒ 正文与字数立即更新（不刷新页面）；
   * 待存内容已由抽屉在恢复前 flush，这里 reset 只为防旧内容被调度器回写。
   */
  function applyRestoredContent(info: {
    content: string;
    updatedAt: string;
    charCount: number;
  }): void {
    autosave.reset();
    baseRef.current = info.updatedAt;
    latestRef.current = info.content;
    setContent(info.content);
    setCharCount(info.charCount);
    setSaveError(null);
    setSaveState("idle");
    setSavedAt(null);
    setEditorEpoch((epoch) => epoch + 1);
    onSaved?.({ charCount: info.charCount, updatedAt: info.updatedAt });
  }

  /**
   * 撤销在途补全的**唯一入口**：断流 + 作废流身份 + 清「在途」标记。
   *
   * `onEnd` 在**手动 abort 时不触发**（`fetchSSE` 的 `!manualAbort` 分支），所以标记不能只靠
   * `onEnd` 清——否则一次 abort 之后 Esc 会永远被吃掉，专注模式的 Esc 退出生效都没了。
   */
  const abortSuggestion = useCallback(() => {
    if (firstTokenTimerRef.current !== null) {
      window.clearTimeout(firstTokenTimerRef.current);
      firstTokenTimerRef.current = null;
    }
    suggestionSeqRef.current += 1;
    suggestionAbortRef.current?.();
    suggestionAbortRef.current = null;
    editorApi?.inlineSuggestion.setPending(false);
  }, [editorApi]);

  // 关总闸 = **立刻**收掉灰字与在途请求（不是「下次触发才生效」）
  useEffect(() => {
    if (suggestionPrefs.enabled || editorApi === null) return;
    abortSuggestion();
    editorApi.inlineSuggestion.clear();
  }, [abortSuggestion, editorApi, suggestionPrefs.enabled]);

  /**
   * 行内补全：发一次补全请求并把流式增量交给装饰层（灰字不在文档里，`Tab` 才落笔）。
   *
   * 失效面 = 切章 / 卸载 / 关闭开关 / 再次触发：统一 `suggestionAbortRef.current?.()` 撤销在途流，
   * 序号守卫丢弃旧流的迟到帧（同 chat 的流身份守卫）。失败只弹一次 toast，不打断输入。
   */
  const requestSuggestion = useCallback(
    (manual: boolean) => {
    if (editorApi === null || chapterId === undefined) return;
    if (!suggestionPrefs.enabled) return; // 总闸关：连请求都不发
    const handle = editorApi.inlineSuggestion;
    abortSuggestion();
    const beforeCursorText = handle.beforeCursor();
    if (!manual) {
      lastAutoAtRef.current = Date.now();
      lastAutoPosRef.current = beforeCursorText.length;
    }
    const seq = ++suggestionSeqRef.current;
    const accumulator = createSuggestionAccumulator();
    handle.setText("");
    handle.setPending(true);
    // 首字超时：慢模型下别让「等待中」占位无限转（静默放弃，不弹错）
    firstTokenTimerRef.current = window.setTimeout(() => {
      firstTokenTimerRef.current = null;
      if (accumulator.raw !== "") return; // 已有字，正常在写
      abortSuggestion();
    }, INLINE_SUGGESTION_FIRST_TOKEN_MS);
    suggestionAbortRef.current = fetchSSE(`${API_BASE_PATH}/chat`, {
      body: buildInlineSuggestionBody(chapterId, beforeCursorText),
      onEvent: (event, data) => {
        if (seq !== suggestionSeqRef.current) return;
        if (event === "error") {
          useUiStore.getState().showToast("补全失败：请检查模型配置后重试", "error", "inline-suggestion");
          handle.setText("");
          handle.setPending(false);
          return;
        }
        const delta = textDeltaOfFrame(data);
        if (delta === null) return;
        const next = accumulator.push(delta);
        if (next.text !== "" && firstTokenTimerRef.current !== null) {
          window.clearTimeout(firstTokenTimerRef.current);
          firstTokenTimerRef.current = null;
        }
        if (next.text !== "") handle.setText(next.text);
        // 客户端这半边的止损：越过「不跨段 / 字面上限」立刻断流（服务端也会 abort）
        if (next.abort) suggestionAbortRef.current?.();
      },
      onEnd: () => {
        if (firstTokenTimerRef.current !== null) {
          window.clearTimeout(firstTokenTimerRef.current);
          firstTokenTimerRef.current = null;
        }
        handle.setPending(false);
        if (seq !== suggestionSeqRef.current) return;
        if (acceptableSuggestion(accumulator.raw) === null) handle.setText("");
      },
    });
    },
    [abortSuggestion, chapterId, editorApi, suggestionPrefs.enabled],
  );

  /** 触发键（`Ctrl/Cmd + Enter`）：判定单源 = lib/inline-suggestion 的 `isInlineSuggestionTrigger` */
  useEffect(() => {
    if (editorApi === null || chapterId === undefined) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!isInlineSuggestionTrigger(event)) return;
      if (!suggestionPrefs.enabled) return; // 总闸关：Ctrl/Cmd+Enter 不拦（保持浏览器默认）
      event.preventDefault();
      requestSuggestion(true);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [chapterId, editorApi, requestSuggestion, suggestionPrefs.enabled]);

  /**
   * 自动触发：进页 / 每次内容变化都重新计一次空闲；到点按 `shouldAutoTrigger` 的规则决定要不要发。
   *
   * **只由内容变化重新计时**（不轮询、不挂全局定时器）：没有输入就不会有新提议，
   * 「按 Esc 后不会立刻再冒出来」也由此天然成立（再次计时要等作者继续写）。
   */
  const armAutoTrigger = useCallback(() => {
    if (!suggestionPrefs.enabled || !suggestionPrefs.auto || focusMode) return;
    if (editorApi === null) return;
    const handle = editorApi.inlineSuggestion;
    const fire = (): void => {
      const ok = shouldAutoTrigger({
        enabled: suggestionPrefs.enabled,
        auto: suggestionPrefs.auto,
        focusMode,
        composing: false,
        hasSelection: false,
        now: Date.now(),
        lastAutoAt: lastAutoAtRef.current,
        lastAutoPos: lastAutoPosRef.current,
        pos: handle.beforeCursor().length,
      });
      if (ok) requestSuggestion(false);
    };
    const timer = window.setTimeout(fire, INLINE_SUGGESTION_IDLE_MS);
    return () => window.clearTimeout(timer);
  }, [editorApi, focusMode, requestSuggestion, suggestionPrefs.auto, suggestionPrefs.enabled]);
  const autoTriggerCleanupRef = useRef<(() => void) | null>(null);
  const rearmAutoTrigger = useCallback(() => {
    autoTriggerCleanupRef.current?.();
    autoTriggerCleanupRef.current = armAutoTrigger() ?? null;
  }, [armAutoTrigger]);
  useEffect(() => {
    rearmAutoTrigger();
    return () => {
      autoTriggerCleanupRef.current?.();
      autoTriggerCleanupRef.current = null;
    };
  }, [rearmAutoTrigger]);

  /**
   * 光标移动也算「动作」：作者点进某一段停住，就该按「光标停顿」计时，
   * 而不是必须打字（只认 docChanged 会让「点进去等」永远不触发）。
   */
  useEffect(() => {
    if (editorApi === null) return;
    return editorApi.inlineSuggestion.onActivity(rearmAutoTrigger);
  }, [editorApi, rearmAutoTrigger]);

  // `Esc` 忽略 = 连流一起断（只清灰字会让下一笔增量把它填回来）
  useEffect(() => {
    if (editorApi === null) return;
    return editorApi.inlineSuggestion.onDismiss(abortSuggestion);
  }, [abortSuggestion]);

  // 卸载 / 切章：撤销在途补全（灰字与失败 toast 不能落到另一章）
  useEffect(() => () => abortSuggestion(), []);

  /** 「回填本章摘要」（C2）：一条普通用户消息 + 本次发送的 `focus_node_id`，并聚焦右栏输入框
   *  （照练习页「让 AI 点评」的姿势；AI 读库里的本章正文，提案更新 `data.result_summary`） */
  function requestChapterSummary(): void {
    sendMessage(CHAPTER_SUMMARY_MESSAGE, { focus_node_id: chapterId });
    requestFocusInput();
  }

  // ============ 导入导出（卡 12.6；2026-11 补 TXT） ============

  /** 本章文件名基名（章标题；大纲未加载时回落「正文」，与页头标题同口径） */
  function documentTitle(): string {
    return chapterTitle ?? "正文";
  }

  /** 导出块 JSON（无损，可再导入） */
  function exportBlocksJson(): void {
    const file = exportDocumentJson(latestRef.current ?? "", documentTitle());
    downloadTextFile(file);
    useUiStore.getState().showToast(`已导出 ${file.fileName}`);
  }

  /** 导出 markdown：**md 有损**（颜色/对齐/嵌套/媒体无表达）——下载前必须先让用户确认 */
  async function exportMarkdown(): Promise<void> {
    if (editorApi === null) return;
    const content = latestRef.current ?? "";
    const ok = await useUiStore.getState().confirm({
      title: "导出 markdown（有损）",
      description: `${MARKDOWN_LOSSY_NOTICE}。需要无损（可再导入）请改用「导出块 JSON」。`,
    });
    if (!ok) return;
    const file = exportDocumentMarkdown(content, documentTitle(), (text) =>
      editorApi.toMarkdown(text),
    );
    downloadTextFile(file);
    useUiStore.getState().showToast(`已导出 ${file.fileName}（有损）`);
  }

  /**
   * 导出纯文本（TXT，**有损**）：正文取编辑器最新块 JSON（`latestRef`，**含未保存改动**），不读服务端；
   * **不弹确认框**（有损已在菜单项名里写明）——直接下载 + 成功 toast 文件名。
   * 文件名基名 = 章名（空 → `正文`）；标题行走 `chapterTxtLabel` 的编号 / 章名回退。
   */
  function exportPlainText(layout: NovelTxtLayout): void {
    try {
      const file = exportDocumentTxt(
        latestRef.current ?? "",
        chapterTitle?.trim() || "正文",
        chapterTxtLabel(chapterLabel, chapterTitle),
        layout,
      );
      downloadTextFile(file);
      useUiStore.getState().showToast(`已导出 ${file.fileName}`);
    } catch {
      // 防御：产物组装 / 下载抛错都必须可见（不静默失败）
      useUiStore.getState().showToast("导出纯文本失败", "error");
    }
  }

  /**
   * 导入落地的唯一路径：**换 key 重挂编辑器**换内容（BlockNote 非受控，外部改写只能重挂），
   * 再把新内容交给自动保存落盘（导入 = 一次用户编辑，不新增端点）。
   */
  function applyImportedContent(next: string): void {
    latestRef.current = next;
    setContent(next);
    setEditorEpoch((epoch) => epoch + 1);
    autosave.schedule(next);
  }

  /** 导入（按扩展名分派；有损 md 必须先确认——判定在 lib/document-io，对话框用全局 confirm） */
  /** 导出四项的统一入口（宽列下拉 / 窄列「更多」子菜单共用，不各写一份） */
  function handleExportKey(key: string): void {
    if (key === "json") exportBlocksJson();
    else if (key === "txt-preserve") exportPlainText("preserve");
    else if (key === "txt-webnovel") exportPlainText("webnovel");
    else void exportMarkdown();
  }

  async function importFile(file: File): Promise<void> {
    if (editorApi === null) return;
    let text: string;
    try {
      text = await readTextFile(file);
    } catch {
      useUiStore.getState().showToast("导入失败：文件读取异常", "error");
      return;
    }
    const plan = planDocumentImport(file.name, text, (markdown) =>
      editorApi.parseMarkdown(markdown),
    );
    switch (plan.action) {
      case "error":
        useUiStore.getState().showToast(plan.message, "error");
        return;
      case "confirm-lossy": {
        const ok = await useUiStore.getState().confirm({
          title: "导入 markdown（有损）",
          description: `${markdownImportConfirmMessage(
            plan.unsupportedCount,
          )}；继续将用文件内容覆盖本章。需要无损请改用块 JSON。`,
        });
        if (!ok) return;
        break;
      }
      case "apply":
        break;
    }
    applyImportedContent(plan.content);
    useUiStore.getState().showToast(`已用 ${file.name} 覆盖本章正文`);
  }

  const notFound = loadError?.code === "OUTLINE_NODE_NOT_FOUND";

  /**
   * 「字数 · 保存态（含保存时刻）」文案（**唯一份**）：常规布局在页头说明行，专注模式在工具条右端——
   * 两处不同时显示（任务约定），文案与时间字符串只有这一处定义（专注态复用同一 JSX，不另算时间）。
   */
  const statusText = (
    <div className="flex items-center gap-2 text-xs text-muted-foreground">
      <span className="tabular-nums">{formatTextLength(charCount) ?? "0 字"}</span>
      <SaveStatus state={saveState} savedAt={savedAt} />
    </div>
  );

  if (notFound) return <ManuscriptMissing />;

  if (loadError !== null && content === null) {
    return <ManuscriptLoadFailure message={loadError.message} onRetry={() => void load()} />;
  }

  return (
    /* 页头常驻（卡 17.1，契约 DESIGN.md §Layout「中栏页头结构 → 页头常驻」）：section 用 `h-full`
       恰好等于中栏滚动容器（MainPanel 的 `min-h-0 flex-1 overflow-y-auto p-6`）内容区 ⇒ 外壳不滚，
       滚动只发生在内层容器里，页头（标题/字数/保存态/上下一章/导入导出）与保存失败错误条留在视口。
       写作面高度链（卡 15.1，DESIGN.md §Components「写作面高度」）在内层容器里续接：
       内层 `flex min-h-0 flex-1 flex-col` → `.bn-container` / `.bn-editor` 的 `flex: 1 1 auto`
       （blocknote.css）据此吸收剩余高度 ⇒ 写作面仍铺满；工具条 `sticky` 贴的是内层容器顶（页头之下）。
       内层容器**不得**写 `items-start`/`self-start`（交叉轴截断会让 `flex:1` 失效，见卡 16.1）。 */
    <section ref={onSectionRef} className="flex h-full min-h-0 flex-col">
      {/* 子栏页头：章标题 + 上/下一章 / 导入 / 导出（24px 图标按钮，窄列不折行）+ 元信息行（字数/保存态）。
          专注模式下整没（契约 DESIGN.md §Layout「专注模式」）——字号/保存态改由工具条右端承载；
          下面是**保存失败错误条**，不受专注模式影响（失败必须可见，不静默） */}
      {!focusMode && (
        <PanelHeader
          title={chapterTitle ?? "正文"}
          leading={headerLeading}
          className="mb-4 -mx-6"
          insetClassName="px-6"
          actions={
            <>
              {/* AI 辅助（2026-12）：三个本机开关收进一枚图标 + Popover（页头回到「一律 24px 图标」；
                  任一开关开启时图标走主色，不新增色值）。契约见 DESIGN.md `inline-suggestion` */}
              <Popover
                trigger="click"
                placement="bottomRight"
                content={
                  <div className="flex flex-col gap-2">
                    <label className="flex items-center justify-between gap-8 text-sm">
                      <span>行内补全</span>
                      <Switch
                        size="small"
                        checked={suggestionPrefs.enabled}
                        onChange={(next) => setSuggestionPref("enabled", next)}
                        aria-label="行内补全"
                      />
                    </label>
                    <label className="flex items-center justify-between gap-8 text-sm">
                      <span>停顿自动</span>
                      <Switch
                        size="small"
                        checked={suggestionPrefs.auto}
                        disabled={!suggestionPrefs.enabled}
                        onChange={(next) => setSuggestionPref("auto", next)}
                        aria-label="停顿自动"
                      />
                    </label>
                    <label className="flex items-center justify-between gap-8 text-sm">
                      <span>实体高亮</span>
                      <Switch
                        size="small"
                        checked={entityHighlightPrefs.enabled}
                        onChange={(next) => setEntityHighlightPref("enabled", next)}
                        aria-label="实体高亮"
                      />
                    </label>
                  </div>
                }
              >
                <Button
                  color="default"
                  variant="text"
                  size="small"
                  icon={<ControlOutlined className="text-sm" />}
                  title="AI 辅助"
                  aria-label="AI 辅助"
                />
              </Popover>
              {/* 导入入口：隐藏文件框（浏览器与桌面同一套；按钮 / 菜单触发，选完清空 value 以便重复选同一文件） */}
              <input
                ref={fileInputRef}
                type="file"
                accept=".md,.json,.txt,text/markdown,application/json,text/plain"
                className="hidden"
                aria-label="选择要导入的正文文件"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file !== undefined) void importFile(file);
                }}
              />
              <Button
                color="default"
                variant="text"
                size="small"
                disabled={neighbors.prev === null}
                icon={<ArrowLeftOutlined className="text-sm" />}
                title={neighbors.prev?.chapter.title ?? "上一章"}
                aria-label="上一章"
                onClick={() =>
                  neighbors.prev !== null && navigate(`${basePath}/${neighbors.prev.chapter.id}`)
                }
              />
              <Button
                color="default"
                variant="text"
                size="small"
                disabled={neighbors.next === null}
                icon={<ArrowRightOutlined className="text-sm" />}
                title={neighbors.next?.chapter.title ?? "下一章"}
                aria-label="下一章"
                onClick={() =>
                  neighbors.next !== null && navigate(`${basePath}/${neighbors.next.chapter.id}`)
                }
              />
              {headerDensity === "full" ? (
                <>
                  <Button
                    color="default"
                    variant="text"
                    size="small"
                    disabled={!actionsState.canImport}
                    icon={<ImportOutlined className="text-sm" />}
                    title="导入"
                    aria-label="导入"
                    onClick={() => fileInputRef.current?.click()}
                  />
                  <Dropdown
                    disabled={!actionsState.canExport}
                    trigger={["click"]}
                    menu={{
                      items: EXPORT_MENU_ITEMS,
                      onClick: ({ key }) => handleExportKey(key),
                    }}
                  >
                    <Button
                      color="default"
                      variant="text"
                      size="small"
                      disabled={!actionsState.canExport}
                      icon={<ExportOutlined className="text-sm" />}
                      title="导出"
                      aria-label="导出"
                    />
                  </Dropdown>
                  <Button
                    color="default"
                    variant="text"
                    size="small"
                    disabled={!actionsState.canSummary}
                    icon={<ThunderboltOutlined className="text-sm" />}
                    title="回填本章摘要"
                    aria-label="回填本章摘要"
                    onClick={requestChapterSummary}
                  />
                  <Button
                    color="default"
                    variant="text"
                    size="small"
                    disabled={!actionsState.canHistory}
                    icon={<HistoryOutlined className="text-sm" />}
                    title="历史"
                    aria-label="历史"
                    onClick={() => setHistoryOpen(true)}
                  />
                  <Button
                    color="default"
                    variant="text"
                    size="small"
                    icon={<HighlightOutlined className="text-sm" />}
                    title={
                      annotations.counts.open > 0
                        ? `批注 · 待处理 ${annotations.counts.open} 条`
                        : "批注"
                    }
                    aria-label="批注"
                    onClick={() => setAnnotationOpen(true)}
                  />
                </>
              ) : (
                <Dropdown
                  trigger={["click"]}
                  menu={{
                    items: [
                      {
                        key: "import",
                        label: "导入",
                        icon: <ImportOutlined />,
                        disabled: !actionsState.canImport,
                      },
                      {
                        key: "export",
                        label: "导出",
                        icon: <ExportOutlined />,
                        disabled: !actionsState.canExport,
                        children: EXPORT_MENU_ITEMS,
                      },
                      { type: "divider" as const },
                      {
                        key: "summary",
                        label: "回填本章摘要",
                        icon: <ThunderboltOutlined />,
                        disabled: !actionsState.canSummary,
                      },
                      {
                        key: "history",
                        label: "历史版本",
                        icon: <HistoryOutlined />,
                        disabled: !actionsState.canHistory,
                      },
                      {
                        key: "annotation",
                        label:
                          annotations.counts.open > 0
                            ? `批注（待处理 ${annotations.counts.open} 条）`
                            : "批注",
                        icon: <HighlightOutlined />,
                      },
                    ],
                    onClick: ({ key }) => {
                      if (key === "import") fileInputRef.current?.click();
                      else if (key === "summary") requestChapterSummary();
                      else if (key === "history") setHistoryOpen(true);
                      else if (key === "annotation") setAnnotationOpen(true);
                    },
                  }}
                >
                  <Button
                    color="default"
                    variant="text"
                    size="small"
                    icon={<EllipsisOutlined className="text-sm" />}
                    title="更多"
                    aria-label="更多"
                  />
                </Dropdown>
              )}
              {headerActions}
            </>
          }
          meta={statusText}
        />
      )}

      {/* 保存失败（可见、不静默）：错误条 + 重试（重发失败内容） */}
      {saveError !== null && (
        <ErrorBanner
          className="mb-3"
          message={saveError}
          onRetry={() => void saveContent(latestRef.current ?? "")}
        />
      )}

      {/* 内层滚动容器：编辑器与大纲兜底提示都在里面（页头与错误条之上已留在外层，不随内容滚动） */}
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        {content === null ? (
          /* 正文加载骨架（大纲未加载不影响正文：标题回落到「正文」） */
          <div className="space-y-2 rounded-md border border-border p-3">
            {Array.from({ length: 5 }, (_, i) => (
              <div
                key={i}
                className={cn(skeletonClass, "h-5")}
                style={{ width: `${92 - i * 12}%` }}
              />
            ))}
          </div>
        ) : (
          <DocumentEditor
            key={editorEpoch}
            initialContent={content}
            annotations={annotationTargets}
            onAnnotationClick={focusAnnotation}
            entities={visibleEntityMarkTargets}
            onEntityHover={handleEntityHover}
            onChange={(next) => {
              handleChange(next);
              rearmAutoTrigger();
            }}
            onTextDelta={(delta) => {
              // 采纳的字不计入码字：章字数含它（事实），码字统计是「作者今天写了多少」。
              // 按**长度**记账而不是一个布尔：一次采纳可能被 BlockNote 拆成多笔增量，
              // 只跳过第一笔会漏掉其余（实测：采纳 145 字 → 本次码字 145）。
              const credited = consumeAcceptance(suppressRemainingRef.current, delta);
              suppressRemainingRef.current = credited.remaining;
              if (credited.countable !== 0 && projectId !== null) {
                recordDelta(projectId, credited.countable, Date.now());
              }
            }}
            onInlineSuggestionAccepted={(text) => {
              suppressRemainingRef.current += text.length;
              // 采纳后光标落在「刚长出的那段末尾」：把它记成「上一次自动的位置」，
              // 于是同处不会再自动冒第二段（红线：**不做链式续写**；继续打字才会换位置）。
              lastAutoAtRef.current = Date.now();
              lastAutoPosRef.current = editorApi?.inlineSuggestion.beforeCursor().length ?? 0;
            }}
            onReady={setEditorApi}
            onFindOpenChange={setFindOpen}
            /* 全部替换 → 下一次保存带 force_snapshot（服务端内容未变 / 409 不压）；
               saving 期间按钮禁用（与工具条保存同一门禁，防同章双发） */
            onReplaceAll={() => {
              forceSnapshotRef.current = true;
            }}
            replaceDisabled={saveState === "saving"}
            /* 字数 · 保存态（含保存时刻）：专注模式下页头已隐藏 ⇒ 改由工具条右端承载同一份 statusText
               （非专注时仍在页头，不同时显示；时间字符串不在工具条另算） */
            status={focusMode ? statusText : undefined}
            /* 专注入口：唯一入口就在工具条右端（DESIGN.md §Components「专注模式入口」） */
            focus={{ active: focusMode, onToggle: () => setFocusMode(!focusMode) }}
            /* 手动保存（卡 14.1）：恒发一次 PUT（不先 flush——会双发）；saving 期间禁用防连点。
               口径见 DESIGN.md §Components「为什么手动「保存」放在工具条而不是页头」 */
            save={{
              onSave: () => void saveNow(),
              saving: saveState === "saving",
            }}
          />
        )}

        {/* 大纲树兜底：只有标题/上下章依赖它，正文本身不受影响（失败时点重试再拉） */}
        {outline === null && (
          <p className="mt-3 text-xs text-muted-foreground">
            大纲未加载，章标题与上下章暂不可用
            <Button
              className="ml-2"
              size="small"
              onClick={() => void useProjectStore.getState().loadOutline({ withMetadata: false })}
            >
              重试
            </Button>
          </p>
        )}
      </div>

      {/* 历史版本抽屉（C2）：挂载 = 打开；打开期间右栏临时收起、关闭还原（不改栏位偏好） */}
      {historyOpen && (
        <ChapterHistoryDrawer
          chapterId={chapterId}
          currentContent={latestRef.current ?? content ?? ""}
          flushPending={() => autosave.flush()}
          onRestored={applyRestoredContent}
          onClose={() => setHistoryOpen(false)}
        />
      )}

      {/* 批注抽屉（2026-12）：与章历史同款（右贴边 / 无遮罩 / 打开期间右栏临时收起） */}
      {annotationOpen && (
        <AnnotationDrawer
          chapterTitle={chapterTitle ?? "本章"}
          rows={annotationRows}
          loading={annotations.loading && annotations.items.length === 0}
          reviewing={reviewing}
          busyId={annotations.busyId}
          selectedId={selectedAnnotationId}
          error={annotations.error}
          onRequestReview={requestAnnotationReview}
          onSelect={focusAnnotation}
          onStatusChange={(id, status) => void annotations.setStatus(id, status)}
          onClose={() => {
            setAnnotationOpen(false);
            setSelectedAnnotationId(null); // 关抽屉 = 取消选中（下次打开不残留）
          }}
        />
      )}

      {/* 409 冲突（仅携带 base_updated_at 保存时可能）：二选一，不自动决定 */}
      <Dialog open={conflictOpen} onOpenChange={(open) => !open && setConflictOpen(false)}>
        <DialogContent width="md">
          <DialogHeader>
            <DialogTitle>正文已被其他窗口修改</DialogTitle>
          </DialogHeader>
          <DialogDescription>
            另一标签页/窗口已保存过这一章。「重新加载」丢弃本页未保存的改动，
            「覆盖保存」用本页内容覆盖服务端版本。
          </DialogDescription>
          <DialogFooter>
            <Button onClick={() => void discardLocalAndReload()}>重新加载（丢弃本地）</Button>
            <Button type="primary" onClick={() => void overwriteRemote()}>
              覆盖保存
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {hoveredEntity !== null && entityHover !== null && entityHighlightPrefs.enabled && (
        <EntityHoverCard
          entity={hoveredEntity}
          anchor={entityHover.rect}
          onMouseEnter={cancelEntityHoverClose}
          onMouseLeave={scheduleEntityHoverClose}
          onClose={closeEntityHover}
        />
      )}
    </section>
  );
}