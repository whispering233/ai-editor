import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent, ReactNode, RefObject } from "react";
import { Button, Input, Segmented, Select } from "antd";
import {
  ArrowLeftOutlined,
  CheckOutlined,
  DeleteOutlined,
  EditOutlined,
  PlusOutlined,
  ReloadOutlined,
  SaveOutlined,
  SlidersOutlined,
  ThunderboltOutlined,
} from "@ant-design/icons";
import type {
  DeductionAnchor,
  DeductionDraftSummary,
  DeductionParams,
  DeductionRound,
  DeductionSession,
} from "@whispering233/ai-editor-shared";
import {
  DEDUCTION_OPENING_CHAPTER_COUNT,
  MAX_DEDUCTION_NAME_CHARS,
  MAX_NODE_TITLE_CHARS,
  deductionPremiseApplies,
} from "@whispering233/ai-editor-shared";
import { DeductionBreadcrumb } from "@/components/deduction/deduction-breadcrumb";
import { DeductionColumns } from "@/components/deduction/deduction-columns";
import { DeductionDraftDetail } from "@/components/deduction/deduction-draft-detail";
import { DeductionParamsDialog } from "@/components/deduction/deduction-params-dialog";
import { DeductionRenameDialog } from "@/components/deduction/deduction-rename-dialog";
import { ConfirmDialog } from "@/components/outline/dialogs";
import { canCloseConfirm } from "@/lib/confirm-dialog";
import { PanelHeader } from "@/components/ui/panel-header";
import { PanelToggleButton } from "@/components/ui/panel-toggle-button";
import { ResizeHandle } from "@/components/ui/resize-handle";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorBanner } from "@/components/ui/error-banner";
import { FieldError } from "@/components/ui/field-error";
import { SaveError } from "@/components/ui/save-error";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useMediaQuery } from "@/hooks/use-media-query";
import {
  DEDUCTION_RAIL_DEFAULT_WIDTH_CSS,
  useDeductionRail,
} from "@/hooks/use-deduction-rail";
import { useDataRefresh } from "@/hooks/use-data-refresh";
import { longTaskElapsedLabel, useElapsedSeconds } from "@/hooks/use-elapsed-seconds";
import { useOutlineLoader } from "@/hooks/use-outline-loader";
import { navigate } from "@/hooks/use-route";
import {
  ApiError,
  createDeductionDraft,
  createDeductionSession,
  createOutlineNode,
  deleteDeductionSession,
  getDeductionDrafts,
  getDeductionSession,
  getDeductionSessions,
  renameDeductionSession,
  selectDeductionCandidate,
} from "@/lib/api";
import {
  defaultDeductionParams,
  startDeductionGeneration,
  withoutDeductionPremise,
  type DeductionGenerationRequest,
} from "@/lib/deduction-generation";
import { defaultDraftName, saveAsDraftBlockedReason } from "@/lib/deduction-draft";
import {
  buildDeductionPath,
  deductionAnchorMeta,
  viewedPathLevel,
} from "@/lib/deduction-path";
import {
  numberOutline,
  ROOT_NODE_ID,
  visibleVolumeOptions,
  volumeChapterOptions,
  type VolumeOption,
} from "@/lib/outline-tree";
import { skeletonClass } from "@/lib/styles";
import { cn } from "@/lib/utils";
import { useChatStore } from "@/stores/chat";
import { useProjectStore } from "@/stores/project";
import { useUiStore } from "@/stores/ui";

const CAPTION_CLASS = "text-xs text-muted-foreground";
const COUNT_CLASS = "shrink-0 text-xs text-muted-foreground tabular-nums";

export type DeductionView = "session" | "draft";

function rowPath(view: DeductionView, id: string): string {
  return `/deduction/${view}/${id}`;
}

function DeductionRow({
  name,
  count,
  selected,
  promoted,
  onSelect,
}: {
  name: string;
  count: string;
  selected: boolean;
  promoted?: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-current={selected ? "page" : undefined}
      title={name}
      className={cn(
        "flex h-8 w-full min-w-0 items-center gap-2 rounded-sm px-2 text-left text-sm text-foreground transition-colors hover:bg-muted/60",
        selected && "bg-accent",
      )}
    >
      <span className="min-w-0 flex-1 truncate">{name}</span>
      {promoted === true && (
        <CheckOutlined title="已提升" className="shrink-0 text-xs text-muted-foreground" />
      )}
      <span className={COUNT_CLASS}>{count}</span>
    </button>
  );
}

function DeductionSection({
  title,
  emptyText,
  children,
}: {
  title: string;
  emptyText: string;
  children: ReactNode[];
}) {
  return (
    <section className="flex flex-col">
      <p className={cn(CAPTION_CLASS, "px-2 pb-1 pt-2")}>{title}</p>
      {children.length === 0 ? (
        <p className={cn(CAPTION_CLASS, "px-2 pb-1")}>{emptyText}</p>
      ) : (
        children
      )}
    </section>
  );
}

function DeductionRail({
  railRef,
  sessions,
  drafts,
  failed,
  sessionId,
  draftId,
  width,
  className,
  leading,
  onCreate,
  onRetry,
}: {
  railRef: RefObject<HTMLElement | null>;
  sessions: DeductionSession[] | null;
  drafts: DeductionDraftSummary[] | null;
  failed: boolean;
  sessionId?: string;
  draftId?: string;
  width?: string;
  className?: string;
  leading?: ReactNode;
  onCreate: () => void;
  onRetry: () => void;
}) {
  return (
    <aside
      ref={railRef}
      style={width === undefined ? undefined : { width }}
      className={cn(
        "flex h-full min-h-0 shrink-0 flex-col border-r border-border",
        className,
      )}
    >
      <PanelHeader
        title="剧情推演"
        leading={leading}
        insetClassName={leading === undefined ? undefined : "px-6"}
        actions={
          <Button
            color="default"
            variant="text"
            size="small"
            icon={<PlusOutlined className="text-base" />}
            onClick={onCreate}
            aria-label="新建推演"
            title="新建推演"
          />
        }
      />
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {sessions === null || drafts === null ? (
          failed ? (
            <ErrorBanner message="推演列表加载失败" onRetry={onRetry} />
          ) : (
            <div className="flex flex-col gap-1">
              {Array.from({ length: 6 }, (_, i) => (
                <div key={i} className={cn(skeletonClass, "h-8")} />
              ))}
            </div>
          )
        ) : (
          <>
            {failed && (
              <ErrorBanner className="mb-2" message="推演列表加载失败" onRetry={onRetry} />
            )}
            <DeductionSection title="推演" emptyText="还没有推演">
              {sessions.map((session) => (
                <DeductionRow
                  key={session.id}
                  name={session.name}
                  count={`${session.roundCount} 轮`}
                  selected={session.id === sessionId}
                  onSelect={() => navigate(rowPath("session", session.id))}
                />
              ))}
            </DeductionSection>
            <DeductionSection title="副大纲" emptyText="还没有副大纲">
              {drafts.map((draft) => (
                <DeductionRow
                  key={draft.id}
                  name={draft.name}
                  count={`${draft.chapterCount} 章`}
                  selected={draft.id === draftId}
                  promoted={draft.promotedAt !== null}
                  onSelect={() => navigate(rowPath("draft", draft.id))}
                />
              ))}
            </DeductionSection>
          </>
        )}
      </div>
    </aside>
  );
}

const FIELD_CLASS = "flex flex-col gap-1";
const FIELD_LABEL_CLASS = "text-sm font-medium text-foreground";

function CreateDeductionDialog({
  startChapterOptions,
  volumeOptions,
  onReloadOutline,
  onOpenChange,
  onCreated,
}: {
  startChapterOptions: { value: string; label: string }[];
  volumeOptions: VolumeOption[];
  onReloadOutline: () => Promise<void>;
  onOpenChange: (open: boolean) => void;
  onCreated: (sessionId: string) => void;
}) {
  const [name, setName] = useState("");
  const [startType, setStartType] = useState<"chapter" | "volume">(
    startChapterOptions.length > 0 ? "chapter" : "volume",
  );
  const [chapterId, setChapterId] = useState("");
  const [volumeId, setVolumeId] = useState("");
  const [volumeName, setVolumeName] = useState("第 1 卷");
  const [nameError, setNameError] = useState<string | null>(null);
  const [chapterError, setChapterError] = useState<string | null>(null);
  const [volumeError, setVolumeError] = useState<string | null>(null);
  const [creatingVolume, setCreatingVolume] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const volumeSelectOptions = volumeOptions.map((volume) => ({
    value: volume.id,
    label: `${volume.label} · ${volume.chapterCount > 0 ? "卷末" : "卷首（暂无章）"}`,
  }));

  async function handleCreateVolume(): Promise<void> {
    const title = volumeName.trim();
    if (title === "") {
      setVolumeError("请填写卷名");
      return;
    }
    setCreatingVolume(true);
    setVolumeError(null);
    try {
      const res = await createOutlineNode({ type: "volume", title, parent_id: ROOT_NODE_ID });
      setVolumeId(res.id);
      setStartType("volume");
      await onReloadOutline();
      useUiStore.getState().showToast(`已新建卷《${title}》`);
    } catch (err) {
      setVolumeError(err instanceof ApiError ? err.message : "新建卷失败，请重试");
    } finally {
      setCreatingVolume(false);
    }
  }

  async function handleSubmit(e: FormEvent): Promise<void> {
    e.preventDefault();
    const trimmedName = name.trim();
    const missingName = trimmedName === "";
    const missingChapter = startType === "chapter" && chapterId === "";
    const missingVolume = startType === "volume" && volumeId === "";
    setNameError(missingName ? "请填写推演名称" : null);
    setChapterError(
      missingChapter
        ? startChapterOptions.length === 0
          ? "这本书还没有属于卷的章；可改用卷末起点"
          : "请选择起点章"
        : null,
    );
    setVolumeError(
      missingVolume
        ? volumeOptions.length === 0
          ? "请先新建第 1 卷"
          : "请选择起点卷"
        : null,
    );
    if (missingName || missingChapter || missingVolume) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const anchor: DeductionAnchor =
        startType === "chapter"
          ? { kind: "outline", chapter_id: chapterId }
          : { kind: "volume", volume_id: volumeId };
      const res = await createDeductionSession({ name: trimmedName, anchor });
      useUiStore.getState().showToast("已新建推演");
      onOpenChange(false);
      onCreated(res.session.id);
    } catch (err) {
      setSubmitError(err instanceof ApiError ? err.message : "创建失败，请重试");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent width="md">
        <DialogHeader>
          <DialogTitle>新建推演</DialogTitle>
        </DialogHeader>
        <form id="create-deduction-form" onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className={FIELD_CLASS}>
            <p className={FIELD_LABEL_CLASS}>名称</p>
            <Input
              autoFocus
              value={name}
              maxLength={MAX_DEDUCTION_NAME_CHARS}
              disabled={submitting}
              placeholder="如：第三卷主线冲突"
              onChange={(e) => {
                setName(e.target.value);
                setNameError(null);
              }}
            />
            {nameError !== null && <FieldError>{nameError}</FieldError>}
          </div>

          <div className={FIELD_CLASS}>
            <p className={FIELD_LABEL_CLASS}>起点类型</p>
            <Segmented
              block
              value={startType}
              disabled={submitting}
              options={[
                { label: "章之后", value: "chapter" },
                { label: "卷末", value: "volume" },
              ]}
              onChange={(value) => {
                setStartType(value as "chapter" | "volume");
                setChapterError(null);
                setVolumeError(null);
              }}
            />
          </div>

          {startType === "chapter" ? (
            <div className={FIELD_CLASS}>
              <p className={FIELD_LABEL_CLASS}>起点章</p>
              {startChapterOptions.length === 0 ? (
                <>
                  <p className={CAPTION_CLASS}>这本书还没有属于卷的可见章；可改用「卷末」起点。</p>
                  {chapterError !== null && <FieldError>{chapterError}</FieldError>}
                </>
              ) : (
                <>
                  <Select
                    showSearch
                    optionFilterProp="label"
                    value={chapterId === "" ? undefined : chapterId}
                    options={startChapterOptions}
                    placeholder="选择起点章"
                    disabled={submitting}
                    onChange={(value: string) => {
                      setChapterId(value);
                      setChapterError(null);
                    }}
                    aria-label="起点章"
                  />
                  {chapterError !== null && <FieldError>{chapterError}</FieldError>}
                  <p className={CAPTION_CLASS}>从这一章之后开始推演（只列属于卷的可见章）</p>
                </>
              )}
            </div>
          ) : (
            <div className={FIELD_CLASS}>
              <p className={FIELD_LABEL_CLASS}>起点卷</p>
              {volumeOptions.length === 0 ? (
                <>
                  <div className="flex gap-2">
                    <Input
                      value={volumeName}
                      maxLength={MAX_NODE_TITLE_CHARS}
                      disabled={submitting || creatingVolume}
                      aria-label="新卷名称"
                      onChange={(e) => {
                        setVolumeName(e.target.value);
                        setVolumeError(null);
                      }}
                    />
                    <Button
                      htmlType="button"
                      onClick={() => void handleCreateVolume()}
                      loading={creatingVolume}
                      disabled={submitting}
                    >
                      新建第 1 卷
                    </Button>
                  </div>
                  {volumeError !== null && <FieldError>{volumeError}</FieldError>}
                  <p className={CAPTION_CLASS}>这本书还没有卷；新建后从卷首开始推演。</p>
                </>
              ) : (
                <>
                  <Select
                    value={volumeId === "" ? undefined : volumeId}
                    options={volumeSelectOptions}
                    placeholder="选择起点卷"
                    disabled={submitting}
                    onChange={(value: string) => {
                      setVolumeId(value);
                      setVolumeError(null);
                    }}
                    aria-label="起点卷"
                  />
                  {volumeError !== null && <FieldError>{volumeError}</FieldError>}
                  <p className={CAPTION_CLASS}>从这一卷的卷末开始推演（空卷 = 卷首）。</p>
                </>
              )}
            </div>
          )}

          {submitError !== null && <p className="text-xs text-error-text">{submitError}</p>}

          <DialogFooter>
            <Button onClick={() => onOpenChange(false)} disabled={submitting}>
              取消
            </Button>
            <Button type="primary" htmlType="submit" loading={submitting}>
              创建
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function SaveAsDraftDialog({
  sessionName,
  roundCount,
  onOpenChange,
  onSubmit,
}: {
  sessionName: string;
  roundCount: number;
  onOpenChange: (open: boolean) => void;
  onSubmit: (name: string) => Promise<void>;
}) {
  const [name, setName] = useState(() => defaultDraftName(sessionName, roundCount));
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent): Promise<void> {
    e.preventDefault();
    const trimmed = name.trim();
    if (trimmed === "") {
      setFieldError("请填写名称");
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    try {
      await onSubmit(trimmed);
      onOpenChange(false);
    } catch (err) {
      setSubmitError(err instanceof ApiError ? err.message : "创建失败，请重试");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (canCloseConfirm(submitting, next)) onOpenChange(false);
      }}
    >
      <DialogContent width="md">
        <DialogHeader>
          <DialogTitle>存为副大纲</DialogTitle>
        </DialogHeader>
        <form id="save-deduction-draft-form" onSubmit={handleSubmit} className="flex flex-col gap-4">
          <p className={CAPTION_CLASS}>
            会把从起点到当前选中候选的整条路径存为一份副大纲（之后与推演树脱钩，可单独编辑）。
          </p>
          <div className={FIELD_CLASS}>
            <p className={FIELD_LABEL_CLASS}>名称</p>
            <Input
              autoFocus
              value={name}
              maxLength={MAX_DEDUCTION_NAME_CHARS}
              disabled={submitting}
              onChange={(e) => {
                setName(e.target.value);
                setFieldError(null);
              }}
            />
            {fieldError !== null && <FieldError>{fieldError}</FieldError>}
          </div>
          {submitError !== null && <SaveError>{submitError}</SaveError>}
          <DialogFooter>
            <Button onClick={() => onOpenChange(false)} disabled={submitting}>
              取消
            </Button>
            <Button type="primary" htmlType="submit" loading={submitting}>
              创建
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface DeductionDetailSnapshot {
  session: DeductionSession;
  rounds: DeductionRound[];
}

interface DeductionGenerationFailure {
  message: string;
  request: DeductionGenerationRequest;
}

function SessionWorkbench({
  sessionId,
  leading,
  onMutated,
  onDeleted,
}: {
  sessionId: string;
  leading?: ReactNode;
  onMutated: () => void;
  onDeleted: () => void;
}) {
  const outline = useProjectStore((s) => s.outline);
  const [snapshot, setSnapshot] = useState<DeductionDetailSnapshot | null>(null);
  const [failed, setFailed] = useState(false);
  const [tick, setTick] = useState(0);
  const [viewedRoundId, setViewedRoundId] = useState<string | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [generationFailure, setGenerationFailure] = useState<DeductionGenerationFailure | null>(
    null,
  );
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [paramsOpen, setParamsOpen] = useState(false);
  const [savingAsDraft, setSavingAsDraft] = useState(false);
  const [params, setParams] = useState<DeductionParams>(() => defaultDeductionParams());
  const generationAbort = useRef<(() => void) | null>(null);
  const paramsSeeded = useRef<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await getDeductionSession(sessionId);
      setSnapshot({ session: res.session, rounds: res.rounds });
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [sessionId]);

  useEffect(() => {
    void load();
  }, [load, tick]);
  useDataRefresh(() => setTick((t) => t + 1));

  useEffect(() => {
    return () => {
      generationAbort.current?.();
      generationAbort.current = null;
    };
  }, []);

  const session = snapshot?.session ?? null;
  const path = useMemo(() => buildDeductionPath(snapshot?.rounds ?? []), [snapshot]);
  const viewedLevel = viewedPathLevel(path, viewedRoundId);
  const atLeaf = viewedLevel !== null && viewedLevel.round.id === path.leafRoundId;
  const leafLevel = path.levels[path.levels.length - 1];
  const openingPremise = useMemo(
    () => deductionPremiseApplies(outline, session?.anchor ?? null, null),
    [outline, session],
  );
  useEffect(() => {
    if (session === null || outline === null || paramsSeeded.current === session.id) return;
    paramsSeeded.current = session.id;
    if (!openingPremise) return;
    const rootRound = path.levels.find((level) => level.round.parentCandidateId === null)?.round;
    setParams(
      rootRound?.params ?? {
        ...defaultDeductionParams(),
        chapter_count: DEDUCTION_OPENING_CHAPTER_COUNT,
      },
    );
  }, [session, outline, openingPremise, path]);
  const anchorMeta = useMemo(
    () => (session === null ? null : deductionAnchorMeta(session.anchor, outline)),
    [session, outline],
  );
  const elapsedLabel = longTaskElapsedLabel(useElapsedSeconds(generating));

  const startGeneration = useCallback(
    (request: DeductionGenerationRequest) => {
      if (generationAbort.current !== null) return;
      setGenerating(true);
      setGenerationFailure(null);
      generationAbort.current = startDeductionGeneration(request, {
        onSubmitted: () => {
          setViewedRoundId(null);
          void load();
          onMutated();
        },
        onFailed: (message) => {
          generationAbort.current = null;
          setGenerating(false);
          setGenerationFailure({ message, request });
        },
        onEnd: () => {
          generationAbort.current = null;
          setGenerating(false);
        },
      });
    },
    [load, onMutated],
  );

  const handleGenerate = () => {
    const leaf = path.levels[path.levels.length - 1];
    if (leaf === undefined) {
      startGeneration({ sessionId, params });
      return;
    }
    if (leaf.selected === null) {
      useUiStore.getState().showToast("先选一条候选，再生成下一轮", "error");
      return;
    }
    startGeneration({ sessionId, parentCandidateId: leaf.selected.id, params: withoutDeductionPremise(params) });
  };

  const handleRerun = () => {
    const leaf = path.levels[path.levels.length - 1];
    if (leaf === undefined) return;
    const rerunParams = leaf.round.parentCandidateId === null ? params : withoutDeductionPremise(params);
    startGeneration({
      sessionId,
      params: rerunParams,
      replaceRoundId: leaf.round.id,
      ...(leaf.round.parentCandidateId === null
        ? {}
        : { parentCandidateId: leaf.round.parentCandidateId }),
    });
  };

  const handleSelect = async (roundId: string, candidateId: string) => {
    if (selecting) return;
    setSelecting(true);
    try {
      const res = await selectDeductionCandidate(sessionId, {
        round_id: roundId,
        candidate_id: candidateId,
      });
      setSnapshot((prev) =>
        prev === null
          ? prev
          : {
              ...prev,
              rounds: prev.rounds.map((round) =>
                round.id === res.round.id
                  ? { ...round, selectedCandidateId: res.round.selectedCandidateId }
                  : round,
              ),
            },
      );
    } catch (err) {
      useUiStore
        .getState()
        .showToast(err instanceof ApiError ? err.message : "选中失败，请重试", "error");
    } finally {
      setSelecting(false);
    }
  };

  const editBlocked = session === null || generating || anchorMeta?.broken === true;
  const editBusy = session === null || generating;
  const leafIsRoot = leafLevel === undefined || leafLevel.round.parentCandidateId === null;
  const premiseApplicable = openingPremise && leafIsRoot;
  const premiseMissing = premiseApplicable && (params.premise?.trim() ?? "") === "";
  const generateBlocked = editBlocked || (leafLevel === undefined && premiseMissing);
  const rerunBlocked =
    editBlocked || (leafLevel !== undefined && leafLevel.round.parentCandidateId === null && premiseMissing);
  const meta = (
    <>
      <span
        className={cn(
          "min-w-0 truncate text-xs",
          anchorMeta?.broken === true ? "text-error-text" : "text-muted-foreground",
        )}
      >
        {anchorMeta?.text ?? ""}
      </span>
      {generating && (
        <span className={cn(CAPTION_CLASS, "ml-auto shrink-0 whitespace-nowrap tabular-nums")}>
          AI 正在推演…{elapsedLabel === null ? "" : ` · ${elapsedLabel}`}
        </span>
      )}
    </>
  );

  const leafCandidateId = leafLevel?.selected?.id ?? null;
  const saveDraftBlockedReason = saveAsDraftBlockedReason({
    sessionLoaded: session !== null,
    generating,
    leafCandidateId,
  });

  const actions = (
    <>
      <Button
        color="default"
        variant="text"
        size="small"
        disabled={editBusy}
        icon={<SlidersOutlined />}
        title="本轮参数"
        aria-label="参数"
        onClick={() => setParamsOpen(true)}
      />
      <Button
        color="default"
        variant="text"
        size="small"
        disabled={editBusy}
        icon={<EditOutlined />}
        title="重命名"
        aria-label="重命名"
        onClick={() => setRenaming(true)}
      />
      <Button
        color="default"
        variant="text"
        size="small"
        disabled={editBusy}
        icon={<DeleteOutlined />}
        title="删除推演"
        aria-label="删除推演"
        onClick={() => setDeleting(true)}
      />
      <Button
        color="default"
        variant="text"
        size="small"
        disabled={saveDraftBlockedReason !== null}
        icon={<SaveOutlined />}
        title={saveDraftBlockedReason ?? "存为副大纲"}
        aria-label="存为副大纲"
        onClick={() => setSavingAsDraft(true)}
      />
      {atLeaf && (
        <Button
          color="default"
          variant="text"
          size="small"
          disabled={rerunBlocked}
          icon={<ReloadOutlined />}
          title={
            premiseMissing && leafLevel !== undefined && leafLevel.round.parentCandidateId === null
              ? "先填写故事前提"
              : "按当前参数重新生成本轮三条"
          }
          aria-label="重跑本轮"
          onClick={handleRerun}
        />
      )}
      <Button
        type="primary"
        size="small"
        disabled={generateBlocked}
        icon={<ThunderboltOutlined />}
        title={
          leafLevel === undefined && premiseMissing
            ? "先填写故事前提"
            : anchorMeta?.broken === true
              ? "起点已失效，不能再生成"
              : "生成下一轮"
        }
        aria-label="生成下一轮"
        onClick={handleGenerate}
      />
    </>
  );

  return (
    <>
      <PanelHeader
        title={
          session === null ? (
            <span className={cn(skeletonClass, "block h-4 w-32")} />
          ) : (
            session.name
          )
        }
        leading={leading}
        meta={meta}
        actions={actions}
        className="-mx-6"
        insetClassName="px-6"
      />
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
        {failed && (
          <ErrorBanner message="推演详情加载失败" onRetry={() => setTick((t) => t + 1)} />
        )}
        {generationFailure !== null && (
          <ErrorBanner
            message={generationFailure.message}
            onRetry={() => startGeneration(generationFailure.request)}
          />
        )}
        {session !== null && premiseMissing && (
          <div className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-muted px-3 py-2">
            <p className={cn(CAPTION_CLASS, "min-w-0 flex-1 text-pretty")}>
              这本书还没有正文；先填写故事前提，AI 才能按它生成开篇。
            </p>
            <Button size="small" type="primary" onClick={() => setParamsOpen(true)}>
              填写故事前提
            </Button>
          </div>
        )}
        {session === null ? (
          failed ? null : (
            <div className="grid gap-3 md:grid-cols-3">
              {Array.from({ length: 3 }, (_, i) => (
                <div key={i} className={cn(skeletonClass, "h-40")} />
              ))}
            </div>
          )
        ) : path.levels.length === 0 ? (
          <EmptyState padding="sm">
            {premiseMissing ? "先填写故事前提，再生成开篇" : "还没有轮次，点右上「生成下一轮」开始推演"}
          </EmptyState>
        ) : (
          <>
            <DeductionBreadcrumb
              path={path}
              currentRoundId={viewedLevel?.round.id ?? ""}
              onSelectRound={setViewedRoundId}
            />
            {viewedLevel !== null && (
              <DeductionColumns
                round={viewedLevel.round}
                selecting={selecting}
                onSelect={
                  atLeaf
                    ? (candidateId) => void handleSelect(viewedLevel.round.id, candidateId)
                    : undefined
                }
              />
            )}
          </>
        )}
      </div>

      {renaming && session !== null && (
        <DeductionRenameDialog
          key={session.id}
          title="重命名推演"
          initialName={session.name}
          onOpenChange={setRenaming}
          onSubmit={async (name) => {
            const res = await renameDeductionSession(session.id, name);
            setSnapshot((prev) => (prev === null ? prev : { ...prev, session: res.session }));
            useUiStore.getState().showToast("已重命名");
            onMutated();
          }}
        />
      )}

      {paramsOpen && (
        <DeductionParamsDialog
          onOpenChange={setParamsOpen}
          initial={params}
          premiseApplicable={premiseApplicable}
          onSave={async (next) => {
            setParams(next);
            useUiStore.getState().showToast("已保存本轮参数");
          }}
        />
      )}

      {savingAsDraft && session !== null && leafCandidateId !== null && (
        <SaveAsDraftDialog
          sessionName={session.name}
          roundCount={session.roundCount}
          onOpenChange={setSavingAsDraft}
          onSubmit={async (name) => {
            const res = await createDeductionDraft({
              session_id: sessionId,
              candidate_id: leafCandidateId,
              name,
            });
            useUiStore.getState().showToast("已存为副大纲");
            onMutated();
            navigate(rowPath("draft", res.draft.id));
          }}
        />
      )}

      {deleting && (
        <ConfirmDialog
          title="删除推演"
          description={`删除「${session?.name ?? ""}」？推演的整棵树（含未选的候选）会一并物理删除，不可恢复；已存的副大纲不受影响。`}
          confirmLabel="删除"
          danger
          onConfirm={async () => {
            await deleteDeductionSession(sessionId);
            useUiStore.getState().showToast("已删除推演");
            onMutated();
            onDeleted();
          }}
          onClose={() => setDeleting(false)}
        />
      )}
    </>
  );
}

export default function Deduction({
  sessionId,
  draftId,
}: {
  sessionId?: string;
  draftId?: string;
}) {
  const config = useProjectStore((s) => s.config);
  const configLoading = useProjectStore((s) => s.configLoading);
  const outline = useProjectStore((s) => s.outline);
  const { reload: reloadOutline } = useOutlineLoader({ withMetadata: false });
  const isDesktop = useMediaQuery("(min-width: 1024px)");
  const {
    layout,
    resizing,
    railRef,
    startResize,
    moveResize,
    endResize,
    toggleCollapse,
  } = useDeductionRail(isDesktop);

  const [snapshot, setSnapshot] = useState<{
    projectId: string;
    sessions: DeductionSession[];
    drafts: DeductionDraftSummary[];
  } | null>(null);
  const [failed, setFailed] = useState(false);
  const [tick, setTick] = useState(0);
  const [creating, setCreating] = useState(false);

  const projectId = config?.id ?? null;
  const current = snapshot !== null && snapshot.projectId === projectId ? snapshot : null;
  const sessions = current?.sessions ?? null;
  const drafts = current?.drafts ?? null;

  const load = useCallback(async (forProject: string) => {
    try {
      const [sessionRes, draftRes] = await Promise.all([
        getDeductionSessions(),
        getDeductionDrafts(),
      ]);
      setSnapshot({
        projectId: forProject,
        sessions: sessionRes.sessions,
        drafts: draftRes.drafts,
      });
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    if (projectId !== null) void load(projectId);
  }, [projectId, load, tick]);
  useDataRefresh(() => setTick((t) => t + 1));

  const startChapterOptions = useMemo(
    () => volumeChapterOptions(outline).map((option) => ({ value: option.id, label: option.label })),
    [outline],
  );
  const volumeOptions = useMemo(() => visibleVolumeOptions(outline), [outline]);
  const hasVisibleOutlineContent = useMemo(
    () => volumeOptions.length > 0 || numberOutline(outline).chapterRows.length > 0,
    [outline, volumeOptions],
  );
  useEffect(() => {
    if (!hasVisibleOutlineContent) return;
    const chat = useChatStore.getState();
    if (chat.focusContext?.deduction_prep === true) chat.clearFocusContext();
  }, [hasVisibleOutlineContent]);
  useEffect(() => {
    return () => {
      const chat = useChatStore.getState();
      if (chat.focusContext?.deduction_prep === true) chat.clearFocusContext();
    };
  }, []);

  function startOpeningDiscussion(): void {
    useChatStore.getState().setFocusContext({ deduction_prep: true });
    useUiStore.getState().requestOpenChat();
  }

  const noProject = config === null && !configLoading;
  const showOnboarding =
    outline !== null &&
    sessions !== null &&
    drafts !== null &&
    sessions.length === 0 &&
    drafts.length === 0 &&
    volumeOptions.length === 0;
  const railCollapsed = isDesktop && layout.collapsed;
  const hasSelection = sessionId !== undefined || draftId !== undefined;
  const showRail = !railCollapsed && (isDesktop || !hasSelection);

  const railToggle = isDesktop ? (
    <PanelToggleButton
      side="left"
      collapsed={railCollapsed}
      label="推演列表"
      onToggle={toggleCollapse}
    />
  ) : undefined;

  let workbench: ReactNode;
  if (noProject) {
    workbench = (
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <EmptyState
          padding="sm"
          action={
            <a href="#/" className="text-sm text-muted-foreground underline hover:text-foreground">
              回到首页打开或创建书籍
            </a>
          }
        >
          未打开项目，无法查看剧情推演
        </EmptyState>
      </div>
    );
  } else if (!hasSelection) {
    workbench = showOnboarding ? (
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <EmptyState
          padding="sm"
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button onClick={startOpeningDiscussion}>先和 AI 讨论开篇</Button>
              <Button type="primary" onClick={() => setCreating(true)}>
                从第 1 卷开始推演
              </Button>
            </div>
          }
        >
          <p className="text-sm font-medium text-foreground">还没有可推演的起点</p>
          <p className={cn(CAPTION_CLASS, "mt-1")}>
            推演需要从某一卷的卷末（或某一章之后）开始；这本书还没有卷。先建第 1 卷，再开始推演。
          </p>
        </EmptyState>
      </div>
    ) : (
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <EmptyState
          padding="sm"
          action={
            sessions !== null && sessions.length === 0 ? (
              <Button type="primary" onClick={() => setCreating(true)}>
                新建推演
              </Button>
            ) : undefined
          }
        >
          从左栏选择一次推演，或新建一次
        </EmptyState>
      </div>
    );
  } else if (sessionId !== undefined) {
    workbench = (
      <SessionWorkbench
        key={sessionId}
        sessionId={sessionId}
        leading={railCollapsed ? railToggle : undefined}
        onMutated={() => setTick((t) => t + 1)}
        onDeleted={() => navigate("/deduction")}
      />
    );
  } else {
    workbench = (
      <DeductionDraftDetail
        key={draftId}
        draftId={draftId ?? ""}
        availableDrafts={drafts ?? []}
        leading={railCollapsed ? railToggle : undefined}
        onMutated={() => setTick((t) => t + 1)}
        onDeleted={() => navigate("/deduction")}
      />
    );
  }

  return (
    <section
      className={cn(
        "-m-6 flex h-[calc(100%+3rem)] min-h-0 overflow-hidden",
        resizing && "select-none",
      )}
    >
      {showRail && (
        <DeductionRail
          railRef={railRef}
          sessions={noProject ? [] : sessions}
          drafts={noProject ? [] : drafts}
          failed={failed}
          sessionId={sessionId}
          draftId={draftId}
          width={
            isDesktop
              ? layout.width !== null
                ? `${layout.width}px`
                : DEDUCTION_RAIL_DEFAULT_WIDTH_CSS
              : undefined
          }
          leading={isDesktop ? railToggle : undefined}
          className={isDesktop ? undefined : "w-full border-r-0"}
          onCreate={() => setCreating(true)}
          onRetry={() => setTick((t) => t + 1)}
        />
      )}
      {isDesktop && !railCollapsed && (
        <ResizeHandle
          label="调整推演列表宽度"
          active={resizing}
          onStart={startResize}
          onMove={moveResize}
          onEnd={endResize}
        />
      )}
      {(isDesktop || hasSelection) && (
        <div className="flex min-h-0 min-w-0 flex-1 flex-col p-6">
          {!isDesktop && hasSelection && (
            <a
              href="#/deduction"
              className="flex h-8 shrink-0 items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground"
            >
              <ArrowLeftOutlined className="text-xs" />
              剧情推演
            </a>
          )}
          {isDesktop && railCollapsed && sessionId === undefined && (
            <div className="flex h-8 shrink-0 items-center">{railToggle}</div>
          )}
          {workbench}
        </div>
      )}

      {creating && (
        <CreateDeductionDialog
          startChapterOptions={startChapterOptions}
          volumeOptions={volumeOptions}
          onReloadOutline={reloadOutline}
          onOpenChange={setCreating}
          onCreated={(id) => {
            setTick((t) => t + 1);
            navigate(rowPath("session", id));
          }}
        />
      )}
    </section>
  );
}