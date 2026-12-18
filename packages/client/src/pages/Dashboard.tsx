import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type Dispatch,
  type FormEvent,
  type ReactNode,
  type RefObject,
  type SetStateAction,
} from "react";
import {
  formatRelativeTime,
  numberVisibleOutline,
  type AuthorEntry,
  type EntityType,
  type NovelTxtLayout,
  type OutlineTree,
  type ProjectConfig,
  type ProjectListBook,
  type WorkspaceKind,
} from "@whispering233/ai-editor-shared";
import {
  BookOutlined,
  DeleteOutlined,
  DownloadOutlined,
  EditOutlined,
  UploadOutlined,
} from "@ant-design/icons";
import { Button, Input, Typography, type InputRef } from "antd";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ErrorBanner } from "@/components/ui/error-banner";
import { BookDeleteDialog, type BookDeleteTarget } from "@/components/shelf/book-delete-dialog";
import { CloudRemoteBooksDialog } from "@/components/shelf/cloud-remote-books-dialog";
import { UnreadableShelfBanner } from "@/components/shelf/unreadable-banner";
import { ExportBookDialog, exportBookToast, type ExportBookKind } from "@/components/shelf/export-book-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { StoryCard } from "@/components/overview/story-card";
import { ContinueWritingCard } from "@/components/overview/continue-writing-card";
import { RecentSessionsCard } from "@/components/overview/recent-sessions-card";
import { OverviewStatusRow } from "@/components/overview/status-row";
import { leaveAfterConfirm } from "@/components/overview/guarded-exit";
import { skeletonClass } from "@/lib/styles";
import {
  OVERVIEW_ENTITY_ORDER,
  continueWritingInfo,
  overviewStatusItems,
  readingProgressInfo,
  recentSessionItems,
  summarizeOutline,
} from "../lib/overview";
import { readLastOpenedChapter } from "../lib/writing";
import {
  ApiError,
  CLIENT_NETWORK_ERROR,
  exportNovelDocx,
  exportNovelEpubZip,
  exportNovelTxt,
  exportNovelZip,
  exportProjectZip,
  getPracticeSamples,
  importProjectZip,
  listEntities,
  renameProject,
  type ProjectList,
} from "../lib/api";
import { NETWORK_ERROR_TEXT, describeExportError, describeImportError, describeOpenError } from "../lib/error-messages";
import { validateBookName } from "../lib/book-name";
import { isCurrentBook } from "../lib/shelf";
import {
  partitionWorkspaces,
  practiceAuthorCards,
  practiceCardStatus,
  WORKSPACE_ENTRY_PATH,
  WORKSPACE_SECTION_TITLE,
  type PracticeAuthorCard,
} from "../lib/workspace";
import { desktopBridge } from "../lib/desktop";
import { cn } from "../lib/utils";
import { navigate } from "../hooks/use-route";
import { buildWorkspacePath, useProjectStore } from "../stores/project";
import { useChatStore } from "../stores/chat";
import { useCloudStore } from "../stores/cloud";
import { useDataRefresh } from "../hooks/use-data-refresh";
import { useCancellableEffect } from "../hooks/use-cancellable-effect";
import { useElapsedSeconds, longTaskElapsedLabel } from "../hooks/use-elapsed-seconds";
import { useUiStore } from "../stores/ui";
import { SaveError } from "@/components/ui/save-error";

function openErrorCode(err: unknown): string | null {
  return err instanceof ApiError ? err.code : null;
}

interface OpenedWorkspaceBarProps {
  config: ProjectConfig;
  renaming: boolean;
  renamingSubmitting: boolean;
  renameValue: string;
  renameError: string | null;
  renameInputRef: RefObject<InputRef | null>;
  currentShelfBook: ProjectListBook | null;
  setRenameValue: Dispatch<SetStateAction<string>>;
  handleRenameSubmit: () => Promise<void>;
  cancelRename: () => void;
  startRename: () => void;
  setExportOpen: Dispatch<SetStateAction<boolean>>;
  setDeleteTarget: Dispatch<SetStateAction<BookDeleteTarget | null>>;
}

function OpenedWorkspaceBar({
  config,
  renaming,
  renamingSubmitting,
  renameValue,
  renameError,
  renameInputRef,
  currentShelfBook,
  setRenameValue,
  handleRenameSubmit,
  cancelRename,
  startRename,
  setExportOpen,
  setDeleteTarget,
}: OpenedWorkspaceBarProps) {
  return (
    <div className="mt-4 rounded-lg border border-primary/30 bg-primary/5 px-4 py-3">
      <div className="flex items-center gap-3">
        <BookOutlined className="shrink-0 text-xl text-primary" />
        {renaming ? (
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <Input
              ref={renameInputRef}
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void handleRenameSubmit();
                } else if (e.key === "Escape") {
                  cancelRename();
                }
              }}
              onBlur={() => void handleRenameSubmit()}
              maxLength={60}
              disabled={renamingSubmitting}
              aria-label="重命名书名"
            />
          </div>
        ) : (
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-foreground">{config.name}</p>
            <p className="text-xs text-muted-foreground">已打开</p>
          </div>
        )}
        {!renaming && (
          <>
            <Button size="small" className="shrink-0" onClick={() => setExportOpen(true)}>
              <DownloadOutlined className="text-sm" />
              导出
            </Button>
            <Button size="small" className="shrink-0" onClick={startRename}>
              <EditOutlined className="text-sm" />
              重命名
            </Button>
            {currentShelfBook !== null && (
              <Button
                size="small"
                className="shrink-0"
                onClick={() => setDeleteTarget(currentShelfBook)}
              >
                <DeleteOutlined className="text-sm" />
                删除
              </Button>
            )}
            <Button
              type="primary"
              size="small"
              className="shrink-0"
              onClick={() => navigate(WORKSPACE_ENTRY_PATH[config.kind])}
            >
              继续创作
            </Button>
          </>
        )}
      </div>
      {renaming && renameError && (
        <SaveError className="mt-1">{renameError}</SaveError>
      )}
    </div>
  );
}

interface NovelShelfSectionProps {
  shelfLoading: boolean;
  shelfError: boolean;
  partitions: Record<WorkspaceKind, ProjectListBook[]>;
  config: ProjectConfig | null;
  openedBadge: ReactNode;
  createOpen: boolean;
  submitting: boolean;
  showPathForm: boolean;
  path: string;
  pathError: string | null;
  bridge: ReturnType<typeof desktopBridge>;
  renderCreateBookForm: (className: string) => ReactNode;
  toggleCreateForm: () => void;
  setDeleteTarget: Dispatch<SetStateAction<BookDeleteTarget | null>>;
  handleOpenBook: (path: string, kind: WorkspaceKind) => Promise<void>;
  setShowPathForm: Dispatch<SetStateAction<boolean>>;
  setPath: Dispatch<SetStateAction<string>>;
  handleOpenPath: (e: FormEvent) => Promise<void>;
  handleBrowse: () => Promise<void>;
}

function NovelShelfSection({
  shelfLoading,
  shelfError,
  partitions,
  config,
  openedBadge,
  createOpen,
  submitting,
  showPathForm,
  path,
  pathError,
  bridge,
  renderCreateBookForm,
  toggleCreateForm,
  setDeleteTarget,
  handleOpenBook,
  setShowPathForm,
  setPath,
  handleOpenPath,
  handleBrowse,
}: NovelShelfSectionProps) {
  return (
    <section className="mt-6">
      <Typography.Title level={5}>{WORKSPACE_SECTION_TITLE.novel}</Typography.Title>
      <div className="mt-3 rounded-lg border border-dashed border-border bg-card px-6 py-6">
        {shelfLoading ? (
          <div className="py-2">
            <div className={cn(skeletonClass, "mx-auto h-6 w-2/3")} />
            <div className={cn(skeletonClass, "mx-auto mt-2 h-4 w-1/2")} />
            <div className="mt-5 space-y-2">
              <div className={cn(skeletonClass, "h-10 rounded-lg")} />
              <div className={cn(skeletonClass, "h-10 rounded-lg")} />
            </div>
          </div>
        ) : partitions.novel.length > 0 ? (
          <>
            <ul className="divide-y divide-hairline-soft overflow-hidden rounded-lg border border-border">
              {partitions.novel.map((book) => {
                const isCurrent = isCurrentBook(book, config);
                return (
                  <li key={book.path}>
                    <div
                      className={cn(
                        "flex w-full items-center gap-1 px-3 py-2.5 transition-colors hover:bg-muted",
                        isCurrent && "bg-primary/10 ring-1 ring-primary/30 ring-inset",
                      )}
                    >
                      <button
                        type="button"
                        title={
                          isCurrent ? `继续创作《${book.name}》` : `打开《${book.name}》`
                        }
                        onClick={() => {
                          if (isCurrent) navigate(WORKSPACE_ENTRY_PATH[book.kind]);
                          else void handleOpenBook(book.path, book.kind);
                        }}
                        className="flex min-w-0 flex-1 items-center gap-3 text-left"
                      >
                        <BookOutlined className="shrink-0 text-base text-muted-foreground/60" />
                        <span className="min-w-0 flex-1 truncate text-sm text-foreground">
                          {book.name}
                        </span>
                        {isCurrent && openedBadge}
                        <span className="shrink-0 text-xs text-muted-foreground">
                          {formatRelativeTime(book.updatedAt)}
                        </span>
                      </button>
                      <Button
                        color="danger"
                        variant="text"
                        size="small"
                        className="shrink-0"
                        title="删除书籍"
                        aria-label="删除书籍"
                        icon={<DeleteOutlined />}
                        onClick={() => setDeleteTarget(book)}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
            <div className="mt-4 border-t border-border pt-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className="rounded-md border border-border px-2.5 py-1 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  onClick={() => toggleCreateForm()}
                >
                  {createOpen ? "收起" : "新建一本…"}
                </button>
              </div>
              {createOpen && renderCreateBookForm("mt-2 flex flex-col gap-2 text-left")}
            </div>
          </>
        ) : shelfError ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            书架加载失败，重试后可查看书籍或新建
          </p>
        ) : (
          <>
            <p className="text-base font-semibold text-foreground">还没有书，先创建一本</p>
            <p className="mt-1 text-xs text-muted-foreground">
              每本书一个独立目录（books/书名/），写作数据互不干扰
            </p>
            {renderCreateBookForm("mx-auto mt-5 flex max-w-xs flex-col gap-2")}
            <p className="mt-2 text-center text-xs text-muted-foreground">
              创建于 创作根/books/书名/ 目录
            </p>
          </>
        )}

        <div className="mt-4 border-t border-border pt-3">
          <button
            type="button"
            className="rounded-md border border-border px-2.5 py-1 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            onClick={() => setShowPathForm((v) => !v)}
          >
            {showPathForm ? "收起" : "打开其他路径…"}
          </button>
          {showPathForm && (
            <form onSubmit={handleOpenPath} className="mt-2 flex flex-col gap-2 text-left">
              <div className="flex items-center gap-2">
                <div className="flex-1">
                  <Input
                    value={path}
                    onChange={(e) => setPath(e.target.value)}
                    placeholder="/absolute/path/to/project（须含 project.json）"
                    disabled={submitting}
                  />
                </div>
                {bridge !== null && (
                  <Button disabled={submitting} onClick={() => void handleBrowse()}>
                    浏览…
                  </Button>
                )}
              </div>
              <div>
                <Button htmlType="submit" disabled={submitting}>
                  打开
                </Button>
              </div>
              {pathError && <SaveError>{pathError}</SaveError>}
            </form>
          )}
        </div>
      </div>
    </section>
  );
}

interface PracticeShelfSectionProps {
  shelfLoading: boolean;
  shelfError: boolean;
  practiceCards: PracticeAuthorCard[];
  config: ProjectConfig | null;
  openedBadge: ReactNode;
  submitting: boolean;
  bookshelf: ProjectList | null;
  practiceSampleCount: number | null;
  handleStartPractice: (author: AuthorEntry) => Promise<void>;
  handleOpenBook: (path: string, kind: WorkspaceKind) => Promise<void>;
}

function PracticeShelfSection({
  shelfLoading,
  shelfError,
  practiceCards,
  config,
  openedBadge,
  submitting,
  bookshelf,
  practiceSampleCount,
  handleStartPractice,
  handleOpenBook,
}: PracticeShelfSectionProps) {
  return (
    <section className="mt-6">
      <Typography.Title level={5}>{WORKSPACE_SECTION_TITLE.practice}</Typography.Title>
      {shelfLoading ? (
        <div className="mt-3 space-y-2">
          <div className={cn(skeletonClass, "h-16 rounded-lg")} />
          <div className={cn(skeletonClass, "h-16 rounded-lg")} />
        </div>
      ) : shelfError ? (
        <p className="mt-3 text-sm text-muted-foreground">加载失败，重试后可查看练习区</p>
      ) : (
        <ul className="mt-3 divide-y divide-hairline-soft overflow-hidden rounded-lg border border-border">
          {practiceCards.map((card) => {
            const isCurrent =
              card.workspace !== null && isCurrentBook(card.workspace, config);
            return (
              <li key={card.author.id}>
                <button
                  type="button"
                  disabled={submitting || bookshelf === null}
                  title={
                    card.workspace === null
                      ? `开始《${card.author.name}》文风练习`
                      : `打开《${card.author.name}》文风练习`
                  }
                  onClick={() => {
                    if (card.workspace === null) void handleStartPractice(card.author);
                    else if (isCurrent) navigate(WORKSPACE_ENTRY_PATH.practice);
                    else void handleOpenBook(card.workspace.path, card.workspace.kind);
                  }}
                  className={cn(
                    "flex w-full flex-col gap-1 px-3 py-2.5 text-left transition-colors hover:bg-muted",
                    isCurrent && "bg-primary/10 ring-1 ring-primary/30 ring-inset",
                  )}
                >
                  <span className="flex items-center gap-3">
                    <span className="min-w-0 flex-1 truncate text-base font-semibold text-foreground">
                      {card.author.name}
                    </span>
                    {isCurrent && openedBadge}
                  </span>
                  <span className="w-full truncate text-xs text-muted-foreground">
                    {card.author.intro}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {practiceCardStatus(card, isCurrent ? practiceSampleCount : null)}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export type DashboardMode = "home" | "overview";

export default function Dashboard({ mode }: { mode: DashboardMode }) {
  const config = useProjectStore((s) => s.config);
  const configLoading = useProjectStore((s) => s.configLoading);
  const outline = useProjectStore((s) => s.outline);
  const outlineLoading = useProjectStore((s) => s.outlineLoading);
  const outlineWithMetadata = useProjectStore((s) => s.outlineWithMetadata);
  const loadOutline = useProjectStore((s) => s.loadOutline);
  const bookshelf = useProjectStore((s) => s.bookshelf);
  const bookshelfLoading = useProjectStore((s) => s.bookshelfLoading);
  const bookshelfError = useProjectStore((s) => s.bookshelfError);
  const loadBookshelf = useProjectStore((s) => s.loadBookshelf);
  const openProjectAt = useProjectStore((s) => s.openProjectAt);
  const createProjectAt = useProjectStore((s) => s.createProjectAt);
  const sessions = useChatStore((s) => s.sessions);
  const sessionsLoading = useChatStore((s) => s.sessionsLoading);
  const sessionsError = useChatStore((s) => s.sessionsError);
  const loadSessions = useChatStore((s) => s.loadSessions);

  const [bookName, setBookName] = useState("");
  const [bookError, setBookError] = useState<string | null>(null);
  const [bookOpenError, setBookOpenError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [practiceSampleCount, setPracticeSampleCount] = useState<number | null>(null);
  const [showPathForm, setShowPathForm] = useState(false);
  const [path, setPath] = useState("");
  const bridge = desktopBridge();
  const [pathError, setPathError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [cloudRestoreOpen, setCloudRestoreOpen] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importName, setImportName] = useState("");
  const [importError, setImportError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const importElapsedHint = longTaskElapsedLabel(useElapsedSeconds(importing));
  const [importConflict, setImportConflict] = useState(false);
  const [importConflictBase, setImportConflictBase] = useState("");
  const [exportOpen, setExportOpen] = useState(false);
  const exportRangeChapters = useMemo(() => {
    if (outline === null) return null;
    const numbering = numberVisibleOutline(outline);
    if (numbering.chapters.length === 0) return null;
    return numbering.chapters.map((chapter) => ({
      id: chapter.chapterId,
      label: `${chapter.volumeLabel}${chapter.chapterLabel} ${chapter.chapterTitle}`.trim(),
    }));
  }, [outline]);
  const [exporting, setExporting] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<BookDeleteTarget | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState("");
  const [renameError, setRenameError] = useState<string | null>(null);
  const [renamingSubmitting, setRenamingSubmitting] = useState(false);
  const renameInputRef = useRef<InputRef>(null);
  const [entityCounts, setEntityCounts] = useState<Partial<Record<EntityType, number>> | null>(
    null,
  );
  const [entitiesTick, setEntitiesTick] = useState(0);

  const [outlineAttempted, setOutlineAttempted] = useState(false);
  const [metadataRepairedTree, setMetadataRepairedTree] = useState<OutlineTree | null>(null);

  const noProject = config === null && !configLoading;
  const outlineSummary = outline ? summarizeOutline(outline.children) : null;

  useEffect(() => {
    if (mode === "home" && !bookshelfLoading && bookshelf === null && bookshelfError === null) {
      void loadBookshelf();
    }
  }, [mode, bookshelfLoading, bookshelf, bookshelfError, loadBookshelf]);

  useCancellableEffect((isCancelled) => {
    if (mode !== "home" || config?.kind !== "practice") {
      setPracticeSampleCount(null);
      return;
    }
    getPracticeSamples()
      .then((res) => {
        if (!isCancelled()) setPracticeSampleCount(res.samples.length);
      })
      .catch(() => {
        if (!isCancelled()) setPracticeSampleCount(null);
      });
  }, [mode, config?.id, config?.kind]);

  useEffect(() => {
    if (mode !== "overview") return;
    setOutlineAttempted(false);
  }, [mode, config?.id]);

  useDataRefresh(() => {
    if (mode !== "overview") return;
    setEntitiesTick((t) => t + 1);
    void loadOutline({ withMetadata: true });
    void loadSessions();
  });

  useEffect(() => {
    setBookOpenError(null);
  }, [config?.id]);

  useEffect(() => {
    if (mode !== "overview" || config === null) return;
    if (outline === null && !outlineLoading && !outlineAttempted) {
      setOutlineAttempted(true);
      void loadOutline({ withMetadata: true });
    }
  }, [mode, config, outline, outlineLoading, outlineAttempted, loadOutline]);

  useEffect(() => {
    if (mode !== "overview" || config === null) return;
    if (outlineLoading || outline === null || outlineWithMetadata) return;
    if (metadataRepairedTree === outline) return;
    setMetadataRepairedTree(outline);
    void loadOutline({ withMetadata: true });
  }, [
    mode,
    config,
    outline,
    outlineLoading,
    outlineWithMetadata,
    metadataRepairedTree,
    loadOutline,
  ]);

  useCancellableEffect((isCancelled) => {
    if (mode !== "overview" || config === null) return;
    setEntityCounts(null);
    Promise.allSettled(
      OVERVIEW_ENTITY_ORDER.map(async (type) => ({
        type,
        total: (await listEntities(type, { limit: 1 })).total,
      })),
    ).then((results) => {
      if (isCancelled()) return;
      const counts: Partial<Record<EntityType, number>> = {};
      for (const result of results) {
        if (result.status === "fulfilled") counts[result.value.type] = result.value.total;
      }
      setEntityCounts(counts);
    });
  }, [mode, config, entitiesTick]);

  useEffect(() => {
    if (mode !== "overview" || config === null) return;
    if (sessions === null && !sessionsLoading && sessionsError === null) {
      void loadSessions();
    }
  }, [mode, config, sessions, sessionsLoading, sessionsError, loadSessions]);

  async function runSubmitting(task: () => Promise<void>, onError: (err: unknown) => unknown) {
    setSubmitting(true);
    return task().catch(onError).finally(() => setSubmitting(false));
  }

  async function handleCreateWorkspace(e: FormEvent) {
    e.preventDefault();
    const name = bookName.trim();
    const nameError = validateBookName(name);
    if (nameError !== null) {
      setBookError(nameError);
      return;
    }
    if (!bookshelf) {
      setBookError("书架未加载，请稍后重试");
      return;
    }
    setBookError(null);
    await runSubmitting(async () => {
      await createProjectAt(buildWorkspacePath(bookshelf.rootPath, "novel", name), {
        name,
        language: "zh",
        kind: "novel",
      });
      await loadBookshelf();
      setBookName("");
      setCreateOpen(false);
      useUiStore.getState().showToast(`已创建并打开《${name}》`);
      navigate(WORKSPACE_ENTRY_PATH.novel);
    }, (err) => setBookError(describeOpenError(openErrorCode(err))));
  }

  async function handleStartPractice(author: AuthorEntry) {
    if (bookshelf === null || submitting) return;
    const workspacePath = buildWorkspacePath(bookshelf.rootPath, "practice", author.name);
    setBookOpenError(null);
    await runSubmitting(async () => {
      await createProjectAt(workspacePath, {
        name: author.name,
        language: "zh",
        kind: "practice",
        author_id: author.id,
      });
      await loadBookshelf();
      useUiStore.getState().showToast(`已开始《${author.name}》文风练习`);
      navigate(WORKSPACE_ENTRY_PATH.practice);
    }, async (err) => {
      if (openErrorCode(err) === "PROJECT_ALREADY_EXISTS") {
        await handleOpenBook(workspacePath, "practice");
        return;
      }
      setBookOpenError(describeOpenError(openErrorCode(err)));
    });
  }

  function toggleCreateForm() {
    setCreateOpen((current) => !current);
    setBookName("");
    setBookError(null);
  }

  async function handleOpenPath(e: FormEvent) {
    e.preventDefault();
    if (!path.trim()) {
      setPathError("请输入项目目录路径（绝对路径）");
      return;
    }
    setPathError(null);
    await runSubmitting(async () => {
      await openProjectAt(path.trim());
      navigate("/overview");
    }, (err) => setPathError(describeOpenError(openErrorCode(err))));
  }

  async function handleOpenBook(path: string, kind: WorkspaceKind) {
    setBookOpenError(null);
    try {
      await openProjectAt(path);
      navigate(WORKSPACE_ENTRY_PATH[kind]);
    } catch (err) {
      setBookOpenError(describeOpenError(openErrorCode(err)));
    }
  }

  async function handleBrowse() {
    if (bridge === null || submitting) return;
    setPathError(null);
    const picked = await bridge.pickDirectory();
    if (picked === null) return;
    setPath(picked);
    await runSubmitting(async () => {
      await openProjectAt(picked);
      navigate("/overview");
    }, (err) => setPathError(describeOpenError(openErrorCode(err))));
  }

  async function handleExportBook(
    name: string,
    kind: ExportBookKind,
    layout: NovelTxtLayout,
    range: { fromChapterId?: string; toChapterId?: string } = {},
  ) {
    if (exporting) return;
    setExporting(true);
    try {
      const { blob, filename } =
        kind === "novel"
          ? await exportNovelZip(range)
          : kind === "txt"
            ? await exportNovelTxt(layout, range)
            : kind === "epub"
              ? await exportNovelEpubZip(range)
              : kind === "docx"
                ? await exportNovelDocx(range)
                : await exportProjectZip();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 0);
      useUiStore.getState().showToast(exportBookToast(kind, name));
      setExportOpen(false);
    } catch (err) {
      useUiStore
        .getState()
        .showToast(
          describeExportError(
            err instanceof ApiError ? err.code : null,
            err instanceof ApiError ? err.message : "导出失败，请重试",
          ),
          "error",
        );
    } finally {
      setExporting(false);
    }
  }

  function evaluateImportConflict(next: string) {
    const trimmed = next.trim();
    const isBookName = (name: string) => bookshelf?.books.some((b) => b.name === name) ?? false;
    if (importConflict) {
      if (
        trimmed === `${importConflictBase} (2)` ||
        (trimmed === importConflictBase && isBookName(trimmed))
      ) {
        return;
      }
      if (isBookName(trimmed)) {
        setImportConflictBase(trimmed);
        setImportName(`${trimmed} (2)`);
        return;
      }
      setImportConflict(false);
      setImportConflictBase("");
      return;
    }
    if (trimmed !== "" && isBookName(trimmed)) {
      setImportConflictBase(trimmed);
      setImportConflict(true);
      setImportName(`${trimmed} (2)`);
    }
  }

  function handleImportNameChange(e: ChangeEvent<HTMLInputElement>) {
    const next = e.target.value;
    setImportName(next);
    evaluateImportConflict(next);
  }

  function handleImportFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null;
    setImportFile(file);
    setImportError(null);
  }

  async function handleImportSubmit(name: string, e?: FormEvent) {
    e?.preventDefault();
    const trimmed = name.trim();
    if (!importFile) {
      setImportError("请选择备份文件");
      return;
    }
    if (trimmed !== "") {
      const err = validateBookName(trimmed);
      if (err !== null) {
        setImportError(err);
        return;
      }
    }
    setImporting(true);
    setImportError(null);
    try {
      const res = await importProjectZip(importFile, trimmed);
      useUiStore
        .getState()
        .showToast(
          res.mode === "restored" ? `已恢复备份《${res.name}》` : `已导入为新书《${res.name}》`,
        );
      await loadBookshelf();
      closeImportDialog();
    } catch (err) {
      const text = describeImportError(
        err instanceof ApiError ? err.code : null,
        err instanceof ApiError ? err.message : "导入失败，请重试",
      );
      setImportError(text);
      if (text !== "") useUiStore.getState().showToast(text, "error");
    } finally {
      setImporting(false);
    }
  }

  function closeImportDialog() {
    setImportOpen(false);
    setImportError(null);
    setImportFile(null);
    setImportName("");
    setImportConflict(false);
    setImportConflictBase("");
  }

  function cancelRename() {
    setRenaming(false);
    setRenameValue("");
    setRenameError(null);
  }

  async function handleRenameSubmit() {
    if (!renaming || renamingSubmitting) return;
    const name = renameValue.trim();
    if (name === useProjectStore.getState().config?.name) {
      cancelRename();
      return;
    }
    const err = validateBookName(name);
    if (err !== null) {
      setRenameError(err);
      return;
    }
    setRenamingSubmitting(true);
    setRenameError(null);
    try {
      await renameProject(name);
      useUiStore.getState().showToast(`已重命名为《${name}》`);
      await Promise.all([loadBookshelf(), useProjectStore.getState().loadConfig()]);
      cancelRename();
    } catch (err) {
      const code: string | null = err instanceof ApiError ? err.code : null;
      if (code === "PROJECT_ALREADY_EXISTS") {
        setRenameError("书架已有同名书籍，请换一个名字");
      } else if (err instanceof ApiError && err.code !== CLIENT_NETWORK_ERROR) {
        setRenameError(err.message);
      } else {
        setRenameError(NETWORK_ERROR_TEXT);
      }
    } finally {
      setRenamingSubmitting(false);
    }
  }

  async function handleBookDeleted(target: BookDeleteTarget) {
    await loadBookshelf();
    if (config === null || target.id !== config.id) return;
    useCloudStore.getState().clearStatus();
    try {
      await useProjectStore.getState().closeProject();
    } catch {
    }
    navigate("/");
  }

  function startRename() {
    setRenameValue(config?.name ?? "");
    setRenameError(null);
    setRenaming(true);
    window.setTimeout(() => renameInputRef.current?.focus(), 0);
  }

  if (configLoading) {
    return (
      <section>
        <p className="mt-4 text-sm text-muted-foreground">加载中…</p>
      </section>
    );
  }

  if (mode === "home") {
    const shelfLoading = bookshelf === null && bookshelfLoading;
    const shelfError = bookshelfError !== null;
    const partitions = partitionWorkspaces(bookshelf?.books ?? null);
    const unreadable = bookshelf?.unreadable ?? [];
    const practiceCards = practiceAuthorCards(bookshelf?.books ?? null);
    const currentShelfBook = bookshelf?.books.find((b) => isCurrentBook(b, config)) ?? null;

    const openedBadge = (
      <span className="shrink-0 rounded border border-border px-1.5 py-0.5 text-xs text-muted-foreground">
        已打开
      </span>
    );

    function renderCreateBookForm(className: string) {
      return (
        <form onSubmit={(e) => void handleCreateWorkspace(e)} className={className}>
          <div className="flex gap-2">
            <Input
              value={bookName}
              onChange={(e) => setBookName(e.target.value)}
              placeholder="书名"
              maxLength={60}
              disabled={submitting}
            />
            <Button type="primary" htmlType="submit" disabled={submitting || bookshelf === null}>
              新建
            </Button>
          </div>
          {bookError && <p className="text-left text-sm text-error-text">{bookError}</p>}
        </form>
      );
    }

    return (
      <section className="mx-auto w-full max-w-2xl px-4">
        <PageHeader
          className="mt-8"
          title="书架"
          description={
            <p className="text-sm text-muted-foreground">
              {config !== null
                ? `当前打开《${config.name}》，切换工作区或继续创作`
                : "选择一本小说或练习区打开，或新建一个"}
            </p>
          }
          action={
            <>
              <Button className="shrink-0" onClick={() => setImportOpen(true)}>
                <UploadOutlined className="text-sm" />
                导入备份
              </Button>
              <Button className="shrink-0" onClick={() => setCloudRestoreOpen(true)}>
                从云端恢复…
              </Button>
            </>
          }
        />

        {bookshelfError !== null && (
          <ErrorBanner
            className="mt-4"
            layout="stack"
            message={
              bookshelfError === CLIENT_NETWORK_ERROR
                ? `${NETWORK_ERROR_TEXT}后重试。`
                : "书架加载失败，请重试。"
            }
            onRetry={() => void loadBookshelf()}
          />
        )}
        <UnreadableShelfBanner items={unreadable} onRetry={() => void loadBookshelf()} />

        {config !== null && (
          <OpenedWorkspaceBar
            config={config}
            renaming={renaming}
            renamingSubmitting={renamingSubmitting}
            renameValue={renameValue}
            renameError={renameError}
            renameInputRef={renameInputRef}
            currentShelfBook={currentShelfBook}
            setRenameValue={setRenameValue}
            handleRenameSubmit={handleRenameSubmit}
            cancelRename={cancelRename}
            startRename={startRename}
            setExportOpen={setExportOpen}
            setDeleteTarget={setDeleteTarget}
          />
        )}

        {bookOpenError !== null && <p className="mt-3 text-sm text-error-text">{bookOpenError}</p>}

        <NovelShelfSection
          shelfLoading={shelfLoading}
          shelfError={shelfError}
          partitions={partitions}
          config={config}
          openedBadge={openedBadge}
          createOpen={createOpen}
          submitting={submitting}
          showPathForm={showPathForm}
          path={path}
          pathError={pathError}
          bridge={bridge}
          renderCreateBookForm={renderCreateBookForm}
          toggleCreateForm={toggleCreateForm}
          setDeleteTarget={setDeleteTarget}
          handleOpenBook={handleOpenBook}
          setShowPathForm={setShowPathForm}
          setPath={setPath}
          handleOpenPath={handleOpenPath}
          handleBrowse={handleBrowse}
        />

        <PracticeShelfSection
          shelfLoading={shelfLoading}
          shelfError={shelfError}
          practiceCards={practiceCards}
          config={config}
          openedBadge={openedBadge}
          submitting={submitting}
          bookshelf={bookshelf}
          practiceSampleCount={practiceSampleCount}
          handleStartPractice={handleStartPractice}
          handleOpenBook={handleOpenBook}
        />

        <Dialog
          open={importOpen}
          onOpenChange={(v) => (v ? setImportOpen(true) : closeImportDialog())}
        >
          <DialogContent width="sm">
            <DialogHeader>
              <DialogTitle>导入书籍</DialogTitle>
              <DialogDescription>
                从备份 zip 导入；与书架已有书 id
                匹配时覆盖恢复，否则导入为新书（同名可重命名或保持原样并存）
              </DialogDescription>
            </DialogHeader>
            <form
              id="import-book-form"
              onSubmit={(e) => {
                e.preventDefault();
                void handleImportSubmit(importName);
              }}
              className="flex flex-col gap-3"
            >
              <input
                type="file"
                accept=".zip,application/zip"
                onChange={handleImportFileChange}
                disabled={importing}
                aria-label="选择备份文件"
                className="block w-full cursor-pointer rounded-md border border-border bg-card px-3 py-1.5 text-sm text-foreground file:mr-2 file:cursor-pointer file:rounded file:border-0 file:bg-muted file:px-2 file:py-1 file:text-xs file:text-muted-foreground disabled:opacity-50"
              />
              <Input
                value={importName}
                onChange={handleImportNameChange}
                placeholder="书名（留空 = 使用备份里的书名）"
                maxLength={60}
                disabled={importing}
              />
              {importConflict && (
                <p className="text-sm text-primary">
                  书架已有同名书籍《{importConflictBase}
                  》——可重命名导入，或保持原样（服务端自动去重）
                </p>
              )}
              {importError && <SaveError>{importError}</SaveError>}
              {importing && (
                <p className="text-xs text-muted-foreground tabular-nums">
                  正在导入{importFile !== null ? `《${importFile.name}》` : ""}…
                  {importElapsedHint !== null ? ` ${importElapsedHint}` : ""}
                </p>
              )}
            </form>
            <DialogFooter>
              <Button onClick={closeImportDialog} disabled={importing}>
                取消
              </Button>
              {importConflict ? (
                <>
                  <Button
                    onClick={() => void handleImportSubmit(importConflictBase)}
                    disabled={importing || importFile === null}
                  >
                    {importing ? "导入中…" : "保持原样导入"}
                  </Button>
                  <Button
                    type="primary"
                    onClick={() => void handleImportSubmit(importName)}
                    disabled={importing || importFile === null}
                  >
                    {importing ? "导入中…" : "重命名导入"}
                  </Button>
                </>
              ) : (
                <Button
                  type="primary"
                  htmlType="submit"
                  form="import-book-form"
                  disabled={importing || importFile === null}
                >
                  {importing ? "导入中…" : "导入"}
                </Button>
              )}
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <ExportBookDialog
          open={exportOpen}
          name={config?.name ?? ""}
          workspaceKind={config?.kind ?? "novel"}
          exporting={exporting}
          {...(exportRangeChapters === null ? {} : { rangeChapters: exportRangeChapters })}
          onExport={(kind, layout, range) => void handleExportBook(config?.name ?? "", kind, layout, range)}
          onOpenChange={setExportOpen}
        />

        <BookDeleteDialog
          book={deleteTarget}
          onOpenChange={(open) => {
            if (!open) setDeleteTarget(null);
          }}
          onDeleted={(book) => void handleBookDeleted(book)}
        />

        <CloudRemoteBooksDialog
          open={cloudRestoreOpen}
          onOpenChange={setCloudRestoreOpen}
          onImported={() => void loadBookshelf()}
        />
      </section>
    );
  }

  if (noProject) {
    return (
      <section className="mx-auto w-full max-w-xl px-4">
        <EmptyState
          padding="sm"
          className="mt-16"
          action={
            <Button href="#/" size="small">
              回到书架
            </Button>
          }
        >
          <span className="block text-base font-semibold text-foreground">还没有打开的书</span>
          <span className="mt-1 block">先到书架选择或创建一本</span>
        </EmptyState>
      </section>
    );
  }

  if (config === null) return null;

  const writingChapter = continueWritingInfo(outline, readLastOpenedChapter(config.id));
  const readingProgress = readingProgressInfo(outline, config.currentPosition);
  const outlinePending = outline === null && (outlineLoading || !outlineAttempted);
  const outlineFailed = outline === null && !outlineLoading && outlineAttempted;
  const sessionItems = recentSessionItems(sessions ?? []);
  const statusItems = overviewStatusItems({
    language: config.language,
    summary: outlineSummary,
    entityTotals: entityCounts,
  });

  return (
    <section className="flex h-full min-h-0 flex-col">
      <PageHeader
        title="项目概览"
        action={
          <Button
            disabled={writingChapter === null}
            title={writingChapter === null ? "还没有可继续的章" : undefined}
            onClick={() => {
              if (writingChapter === null) return;
              const target = writingChapter.id;
              leaveAfterConfirm(() => navigate(`/writing/${target}`));
            }}
          >
            继续写作
          </Button>
        }
      />
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto @container">
        <div className="grid grid-cols-1 gap-4 @min-[460px]:grid-cols-3">
          <StoryCard
            className="min-w-0 @min-[460px]:col-span-2"
            baseline={{
              logline: config.logline,
              premise: config.premise,
              storyConcept: config.storyConcept,
            }}
          />
          <div className="flex min-w-0 flex-col gap-4 @min-[460px]:col-span-1">
            <ContinueWritingCard
              chapter={writingChapter}
              readingProgress={readingProgress}
              loading={outlinePending}
              failed={outlineFailed}
              onRetry={() => setOutlineAttempted(false)}
            />
            <RecentSessionsCard
              items={sessionItems}
              loading={sessions === null && sessionsError === null}
              error={sessions === null && sessionsError !== null}
              onRetry={() => void loadSessions()}
            />
          </div>
        </div>
        <OverviewStatusRow items={statusItems} />
      </div>
    </section>
  );
}
