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

interface LoadFailure {
  code: string;
  message: string;
}

function toLoadFailure(err: unknown): LoadFailure {
  return err instanceof ApiError
    ? { code: err.code, message: err.message }
    : { code: "CLIENT_NETWORK_ERROR", message: "网络请求失败" };
}

export interface ChapterEditorProps {
  outline: OutlineTree | null;
  chapterId: string;
  basePath: "/writing";
  onSaved?: (info: { charCount: number; updatedAt: string }) => void;
  headerLeading?: ReactNode;
  headerActions?: ReactNode;
  entityDirectory?: readonly EntityDirectoryItem[];
}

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
  const [content, setContent] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<LoadFailure | null>(null);
  const [charCount, setCharCount] = useState(0);
  const [editorEpoch, setEditorEpoch] = useState(0);
  const [editorApi, setEditorApi] = useState<DocumentEditorApi | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const unsavedForUnload = saveState === "pending" || saveState === "saving";
  useEffect(() => {
    setUnsavedChanges("chapter", unsavedForUnload);
  }, [unsavedForUnload]);
  useEffect(() => () => setUnsavedChanges("chapter", false), []);
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [conflictOpen, setConflictOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [annotationOpen, setAnnotationOpen] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [reviewRequested, setReviewRequested] = useState(false);
  const [selectedAnnotationId, setSelectedAnnotationId] = useState<string | null>(null);
  const focusMode = useUiStore((s) => s.focusMode);
  const setFocusMode = useUiStore((s) => s.setFocusMode);
  const projectId = useProjectStore((s) => s.config?.id ?? null);
  const recordDelta = useWritingSessionStore((s) => s.recordDelta);
  const sendMessage = useChatStore((s) => s.sendMessage);
  const requestFocusInput = useChatStore((s) => s.requestFocusInput);
  const streaming = useChatStore((s) => s.streaming);

  const baseRef = useRef<string | null>(null);
  const latestRef = useRef<string | null>(null);

  const reviewing = reviewRequested && streaming;
  useEffect(() => {
    if (!streaming) setReviewRequested(false);
  }, [streaming]);
  const annotations = useAnnotations(chapterId, reviewing);
  const { prefs: entityHighlightPrefs, setPref: setEntityHighlightPref } = useEntityHighlightPrefs();
  const entityMarkTargets = useMemo(
    () => toEntityMarkTargets(entityDirectory ?? []),
    [entityDirectory],
  );
  const visibleEntityMarkTargets = useMemo(
    () => (entityHighlightPrefs.enabled ? entityMarkTargets : []),
    [entityHighlightPrefs.enabled, entityMarkTargets],
  );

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
  const annotationPlainText = useMemo(
    () => documentJsonToPlainText(latestRef.current ?? content ?? ""),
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
  const [sectionWidthRef, sectionWidth] = useElementWidth<HTMLElement>();
  const headerDensity = chapterHeaderDensity(sectionWidth);
  const actionsState = {
    canImport: editorApi !== null,
    canExport: editorApi !== null,
    canSummary: !streaming && canRequestChapterSummary(charCount),
    canHistory: content !== null,
  };
  const onSectionRef = useCallback(
    (node: HTMLElement | null) => {
      annotationRootRef.current = node;
      sectionWidthRef(node);
    },
    [sectionWidthRef],
  );

  const focusAnnotation = useCallback((id: string): void => {
    setAnnotationOpen(true);
    setSelectedAnnotationId(id);
    const element = annotationRootRef.current?.querySelector(`[data-annotation-id="${id}"]`);
    if (element === null || element === undefined) return;
    element.scrollIntoView({ block: "center", behavior: "smooth" });
    element.classList.add("annotation-mark-flash");
    window.setTimeout(() => element.classList.remove("annotation-mark-flash"), 1200);
  }, []);

  function requestAnnotationReview(): void {
    if (streaming) return;
    sendMessage(ANNOTATION_REVIEW_MESSAGE, { annotation_review: { chapter_id: chapterId } });
    if (useChatStore.getState().streaming) setReviewRequested(true);
    requestFocusInput();
  }

  const unmountedRef = useRef(false);
  const suggestionAbortRef = useRef<(() => void) | null>(null);
  const suggestionSeqRef = useRef(0);
  const suppressRemainingRef = useRef(0);
  const firstTokenTimerRef = useRef<number | null>(null);
  const lastAutoAtRef = useRef(0);
  const lastAutoPosRef = useRef(-1);
  const { prefs: suggestionPrefs, setPref: setSuggestionPref } = useInlineSuggestionPrefs();

  const node = outline === null ? null : findNode(outline.children, chapterId);
  const chapterTitle = node !== null && node.type === "chapter" ? node.title : null;
  const neighbors = useMemo(() => chapterNeighbors(outline, chapterId), [outline, chapterId]);
  const chapterLabel = useMemo(
    () => numberOutline(outline).labels.get(chapterId) ?? null,
    [outline, chapterId],
  );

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
      setSavedAt(null);
      setEditorEpoch((epoch) => epoch + 1);
    } catch (err) {
      setLoadError(toLoadFailure(err));
    }
  }

  useEffect(() => {
    void load();
  }, [chapterId]);

  function reportDetachedSaveFailure(action: ManuscriptErrorAction): void {
    const message = detachedSaveFailureMessage({ label: chapterLabel ?? chapterTitle, action });
    if (message === null) return;
    useUiStore.getState().showToast(message, "error", "save");
  }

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
        ...(options.forceSnapshot === true ? { forceSnapshot: true } : {}),
      });
      baseRef.current = res.updatedAt;
      setCharCount(res.charCount);
      setSaveError(null);
      setSaveState(latestRef.current === text ? "saved" : "pending");
      setSavedAt(new Date());
      onSaved?.({ charCount: res.charCount, updatedAt: res.updatedAt });
      return true;
    } catch (err) {
      const failure = toLoadFailure(err);
      const action = manuscriptErrorAction(failure.code);
      if (unmountedRef.current) {
        reportDetachedSaveFailure(action);
        return false;
      }
      setSaveState("idle");
      switch (action) {
        case "conflict":
          setConflictOpen(true);
          break;
        case "missing":
          setContent(null);
          setLoadError(failure);
          break;
        default:
          setSaveError(failure.message);
      }
      return false;
    }
  }

  const saveChainRef = useRef<Promise<unknown>>(Promise.resolve());

  function saveNow(): Promise<void | boolean> {
    const run = saveChainRef.current.then(async () => {
      const ok = await saveContent(latestRef.current ?? "");
      if (ok === true) useUiStore.getState().showToast("已保存", "success", "save");
      return ok;
    });
    saveChainRef.current = run;
    return run;
  }

  const saveRef = useRef(saveContent);
  useEffect(() => {
    saveRef.current = saveContent;
  });
  const forceSnapshotRef = useRef(false);
  const autosave = useMemo(
    () =>
      createAutosave({
        delayMs: AUTOSAVE_DELAY_MS,
        save: async (text) => {
          const forceSnapshot = forceSnapshotRef.current;
          forceSnapshotRef.current = false;
          await saveRef.current(text, { forceSnapshot });
        },
      }),
    [],
  );

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      void autosave.flush();
    };
  }, [autosave]);

  useSaveShortcut(() => saveNow(), content !== null);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key !== "Escape") return;
      if (findOpen) {
        event.preventDefault();
        return;
      }
      if (!focusMode) return;
      if (hasVisibleOverlay()) return;
      setFocusMode(false);
    }
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [findOpen, focusMode, setFocusMode]);

  function handleChange(text: string): void {
    latestRef.current = text;
    setSaveState("pending");
    autosave.schedule(text);
  }

  async function discardLocalAndReload(): Promise<void> {
    setConflictOpen(false);
    autosave.reset();
    await load();
  }

  async function overwriteRemote(): Promise<void> {
    setConflictOpen(false);
    await saveContent(latestRef.current ?? "", { force: true });
  }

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

  useEffect(() => {
    if (suggestionPrefs.enabled || editorApi === null) return;
    abortSuggestion();
    editorApi.inlineSuggestion.clear();
  }, [abortSuggestion, editorApi, suggestionPrefs.enabled]);

  const requestSuggestion = useCallback(
    (manual: boolean) => {
    if (editorApi === null || chapterId === undefined) return;
    if (!suggestionPrefs.enabled) return;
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
    firstTokenTimerRef.current = window.setTimeout(() => {
      firstTokenTimerRef.current = null;
      if (accumulator.raw !== "") return;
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

  useEffect(() => {
    if (editorApi === null || chapterId === undefined) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!isInlineSuggestionTrigger(event)) return;
      if (!suggestionPrefs.enabled) return;
      event.preventDefault();
      requestSuggestion(true);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [chapterId, editorApi, requestSuggestion, suggestionPrefs.enabled]);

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

  useEffect(() => {
    if (editorApi === null) return;
    return editorApi.inlineSuggestion.onActivity(rearmAutoTrigger);
  }, [editorApi, rearmAutoTrigger]);

  useEffect(() => {
    if (editorApi === null) return;
    return editorApi.inlineSuggestion.onDismiss(abortSuggestion);
  }, [abortSuggestion]);

  useEffect(() => () => abortSuggestion(), []);

  function requestChapterSummary(): void {
    sendMessage(CHAPTER_SUMMARY_MESSAGE, { focus_node_id: chapterId });
    requestFocusInput();
  }

  function documentTitle(): string {
    return chapterTitle ?? "正文";
  }

  function exportBlocksJson(): void {
    const file = exportDocumentJson(latestRef.current ?? "", documentTitle());
    downloadTextFile(file);
    useUiStore.getState().showToast(`已导出 ${file.fileName}`);
  }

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
      useUiStore.getState().showToast("导出纯文本失败", "error");
    }
  }

  function applyImportedContent(next: string): void {
    latestRef.current = next;
    setContent(next);
    setEditorEpoch((epoch) => epoch + 1);
    autosave.schedule(next);
  }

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
    <section ref={onSectionRef} className="flex h-full min-h-0 flex-col">
      {!focusMode && (
        <PanelHeader
          title={chapterTitle ?? "正文"}
          leading={headerLeading}
          className="mb-4 -mx-6"
          insetClassName="px-6"
          actions={
            <>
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

      {saveError !== null && (
        <ErrorBanner
          className="mb-3"
          message={saveError}
          onRetry={() => void saveContent(latestRef.current ?? "")}
        />
      )}

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        {content === null ? (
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
              const credited = consumeAcceptance(suppressRemainingRef.current, delta);
              suppressRemainingRef.current = credited.remaining;
              if (credited.countable !== 0 && projectId !== null) {
                recordDelta(projectId, credited.countable, Date.now());
              }
            }}
            onInlineSuggestionAccepted={(text) => {
              suppressRemainingRef.current += text.length;
              lastAutoAtRef.current = Date.now();
              lastAutoPosRef.current = editorApi?.inlineSuggestion.beforeCursor().length ?? 0;
            }}
            onReady={setEditorApi}
            onFindOpenChange={setFindOpen}
            onReplaceAll={() => {
              forceSnapshotRef.current = true;
            }}
            replaceDisabled={saveState === "saving"}
            status={focusMode ? statusText : undefined}
            focus={{ active: focusMode, onToggle: () => setFocusMode(!focusMode) }}
            save={{
              onSave: () => void saveNow(),
              saving: saveState === "saving",
            }}
          />
        )}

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

      {historyOpen && (
        <ChapterHistoryDrawer
          chapterId={chapterId}
          currentContent={latestRef.current ?? content ?? ""}
          flushPending={() => autosave.flush()}
          onRestored={applyRestoredContent}
          onClose={() => setHistoryOpen(false)}
        />
      )}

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
            setSelectedAnnotationId(null);
          }}
        />
      )}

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