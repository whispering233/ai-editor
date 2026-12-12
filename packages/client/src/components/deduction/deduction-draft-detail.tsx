import { useCallback, useEffect, useMemo, useState } from "react";
import { Button, Input, Select } from "antd";
import { DeleteOutlined, EditOutlined, ExportOutlined } from "@ant-design/icons";
import {
  CHAPTER_FUNCTION_LABEL,
  CHAPTER_FUNCTIONS,
  CHAPTER_TENSION_LABEL,
  CHAPTER_TENSIONS,
  MAX_NODE_SUMMARY_CHARS,
} from "@whispering233/ai-editor-shared";
import type {
  DeductionDraft,
  DeductionInherited,
  DeductionPromoteRes,
} from "@whispering233/ai-editor-shared";
import {
  ApiError,
  deleteDeductionDraft,
  getDeductionDraft,
  promoteDeductionDraft,
  updateDeductionDraft,
} from "@/lib/api";
import {
  deductionDraftChaptersForm,
  deductionDraftDirty,
  deductionDraftPatchChapters,
  draftAnchorText,
  isDraftPromoted,
  type DeductionDraftChapterForm,
} from "@/lib/deduction-draft";
import {
  PROMOTE_CONFIRM,
  promoteBlockedReason,
  promoteFailure,
  promoteResultView,
  type PromoteFailure,
  type PromoteResultView,
} from "@/lib/deduction-promote";
import { useUnsavedGuard } from "@/hooks/use-unsaved-guard";
import { useDataRefresh } from "@/hooks/use-data-refresh";
import { PanelHeader } from "@/components/ui/panel-header";
import { SectionCard } from "@/components/ui/section-card";
import { ErrorBanner } from "@/components/ui/error-banner";
import { RefChip } from "@/components/ui/ref-chip";
import { SaveError } from "@/components/ui/save-error";
import { TagsEditor } from "@/components/ui/tags-editor";
import { TypeChip } from "@/components/ui/tag-chip";
import { ConfirmDialog } from "@/components/outline/dialogs";
import { skeletonClass } from "@/lib/styles";
import { useProjectStore } from "@/stores/project";
import { useUiStore } from "@/stores/ui";
import { cn } from "@/lib/utils";
import { DeductionRenameDialog } from "./deduction-rename-dialog";

const CAPTION_CLASS = "text-xs text-muted-foreground";
const FIELD_CLASS = "flex flex-col gap-1";
const FIELD_LABEL_CLASS = "text-sm font-medium text-foreground";

interface DeductionDraftSnapshot {
  draft: DeductionDraft;
  inherited: DeductionInherited;
}

const FUNCTION_OPTIONS = CHAPTER_FUNCTIONS.map((value) => ({
  value,
  label: CHAPTER_FUNCTION_LABEL[value],
}));

const TENSION_OPTIONS = CHAPTER_TENSIONS.map((value) => ({
  value,
  label: CHAPTER_TENSION_LABEL[value],
}));

function DraftChapterCard({
  index,
  chapter,
  readOnly,
  onChange,
  onRemove,
}: {
  index: number;
  chapter: DeductionDraftChapterForm;
  readOnly: boolean;
  onChange: (next: DeductionDraftChapterForm) => void;
  onRemove?: () => void;
}) {
  return (
    <SectionCard
      title={`第${index + 1}章`}
      action={
        onRemove === undefined ? undefined : (
          <Button
            color="danger"
            variant="text"
            size="small"
            icon={<DeleteOutlined />}
            title="删除这一章"
            aria-label={`删除第${index + 1}章`}
            onClick={onRemove}
          />
        )
      }
    >
      <div className="flex flex-col gap-3">
        <div className={FIELD_CLASS}>
          <p className={FIELD_LABEL_CLASS}>标题</p>
          <Input
            value={chapter.title}
            disabled={readOnly}
            onChange={(e) => onChange({ ...chapter, title: e.target.value })}
          />
        </div>
        <div className={FIELD_CLASS}>
          <p className={FIELD_LABEL_CLASS}>摘要</p>
          <Input.TextArea
            value={chapter.summary}
            rows={3}
            maxLength={MAX_NODE_SUMMARY_CHARS}
            disabled={readOnly}
            onChange={(e) => onChange({ ...chapter, summary: e.target.value })}
          />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className={FIELD_CLASS}>
            <p className={FIELD_LABEL_CLASS}>叙事功能</p>
            <Select
              value={chapter.function}
              options={FUNCTION_OPTIONS}
              disabled={readOnly}
              placeholder="（未设置）"
              onChange={(value) => onChange({ ...chapter, function: value })}
              aria-label={`第${index + 1}章叙事功能`}
            />
          </div>
          <div className={FIELD_CLASS}>
            <p className={FIELD_LABEL_CLASS}>张力度</p>
            <Select
              value={chapter.tension}
              options={TENSION_OPTIONS}
              disabled={readOnly}
              placeholder="（未设置）"
              onChange={(value) => onChange({ ...chapter, tension: value })}
              aria-label={`第${index + 1}章张力度`}
            />
          </div>
        </div>
        <div className={FIELD_CLASS}>
          <p className={FIELD_LABEL_CLASS}>剧情线标签</p>
          {readOnly ? (
            <p className={cn(CAPTION_CLASS, "min-h-6")}>
              {chapter.tags.length === 0 ? "（无）" : chapter.tags.join("、")}
            </p>
          ) : (
            <TagsEditor
              values={chapter.tags}
              onChange={(tags) => onChange({ ...chapter, tags })}
              placeholder="回车续行"
            />
          )}
        </div>
      </div>
    </SectionCard>
  );
}

export interface DeductionDraftFormProps {
  draft: DeductionDraft;
  inherited: DeductionInherited;
  upstreamDraftName: string | null;
  chapters: DeductionDraftChapterForm[];
  readOnly: boolean;
  dirty: boolean;
  saving: boolean;
  saveError: string | null;
  promoting: boolean;
  promoteBlockedReason: string | null;
  promoteError: PromoteFailure | null;
  promoteResult: PromoteResultView | null;
  onChangeChapter: (index: number, next: DeductionDraftChapterForm) => void;
  onRemoveChapter: (index: number) => void;
  onSave: () => void;
  onPromote: () => void;
}

function PromoteResultCard({ result }: { result: PromoteResultView }) {
  return (
    <SectionCard title="已落地">
      <div className="flex flex-col gap-3">
        <p className={CAPTION_CLASS}>
          {result.volumeTitle === null ? "已追加到主大纲" : `已追加到「${result.volumeTitle}」`}
        </p>
        <ol className="flex flex-col gap-1">
          {result.chapters.map((chapter) => (
            <li
              key={chapter.id}
              className="flex min-w-0 items-center gap-2 text-sm text-foreground"
            >
              {chapter.label !== null && (
                <TypeChip tone="soft" className="min-w-14 justify-center tabular-nums">
                  {chapter.label}
                </TypeChip>
              )}
              <RefChip
                to={`/outline/${chapter.id}`}
                className="min-w-0 truncate"
                title="在大纲中打开这一章"
              >
                {chapter.title}
              </RefChip>
            </li>
          ))}
        </ol>
        {result.segments.length > 1 && (
          <div className="flex flex-col gap-1">
            <p className={CAPTION_CLASS}>连带提升了上游副大纲（链首 → 本副大纲）</p>
            <ol className="flex flex-col gap-1">
              {result.segments.map((segment) => (
                <li
                  key={segment.draftId}
                  className="flex min-w-0 items-center gap-2 text-sm text-foreground"
                >
                  <span className="min-w-0 flex-1 truncate">{segment.name}</span>
                  <span className={cn(CAPTION_CLASS, "shrink-0 tabular-nums")}>
                    {segment.chapterCount} 章
                  </span>
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>
    </SectionCard>
  );
}

export function DeductionDraftForm({
  draft,
  inherited,
  upstreamDraftName,
  chapters,
  readOnly,
  dirty,
  saving,
  saveError,
  promoting,
  promoteBlockedReason: promoteBlocked,
  promoteError,
  promoteResult,
  onChangeChapter,
  onRemoveChapter,
  onSave,
  onPromote,
}: DeductionDraftFormProps) {
  const inheritedChapters = inherited.nodes.filter((node) => node.type === "chapter");

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
      {promoteError !== null && (
        <ErrorBanner
          message={promoteError.message}
          onRetry={promoteError.kind === "other" ? onPromote : undefined}
          actions={
            promoteError.kind === "other" ? undefined : (
              <Button size="small" href="#/outline">
                去大纲页
              </Button>
            )
          }
        />
      )}

      {promoteResult !== null && <PromoteResultCard result={promoteResult} />}

      {readOnly && (
        <p className={CAPTION_CLASS}>已提升到主大纲，内容已冻结</p>
      )}

      {inherited.broken === true ? (
        <ErrorBanner message="起点已失效（上游章节或副大纲已被删除），继承段无法显示" />
      ) : (
        <SectionCard title="起点之前的章">
          {inheritedChapters.length === 0 ? (
            <p className={CAPTION_CLASS}>（没有继承章）</p>
          ) : (
            <ol className="flex flex-col gap-1">
              {inheritedChapters.map((node, index) => (
                <li
                  key={node.id}
                  title="来自主大纲 / 上游副大纲，不可在此编辑"
                  className="flex min-w-0 items-center gap-2 text-sm text-foreground"
                >
                  <TypeChip tone="soft" className="min-w-14 justify-center tabular-nums">
                    第{index + 1}章
                  </TypeChip>
                  <span className="min-w-0 flex-1 truncate">{node.title}</span>
                </li>
              ))}
            </ol>
          )}
          <p className={cn(CAPTION_CLASS, "mt-2")}>
            {draftAnchorText(draft.anchor, inherited, upstreamDraftName)}
          </p>
        </SectionCard>
      )}

      {chapters.length === 0 ? (
        <p className={CAPTION_CLASS}>还没有生成章（本副大纲的章已全部删除）</p>
      ) : (
        chapters.map((chapter, index) => (
          <DraftChapterCard
            key={chapter.id}
            index={index}
            chapter={chapter}
            readOnly={readOnly}
            onChange={(next) => onChangeChapter(index, next)}
            onRemove={readOnly ? undefined : () => onRemoveChapter(index)}
          />
        ))
      )}

      {saveError !== null && <SaveError>{saveError}</SaveError>}

      <div className="flex items-center gap-2">
        <Button
          type="primary"
          disabled={!dirty || readOnly}
          loading={saving}
          onClick={onSave}
          title={readOnly ? "已提升，内容已冻结" : undefined}
        >
          保存
        </Button>
        <Button
          icon={<ExportOutlined />}
          loading={promoting}
          disabled={promoteBlocked !== null}
          title={promoteBlocked ?? "提升为主大纲"}
          aria-label="提升为主大纲"
          onClick={onPromote}
        >
          提升为主大纲
        </Button>
      </div>
    </div>
  );
}

function DeductionDraftHeader({
  name,
  metaText,
  leading,
  promoted,
  busy,
  promoting,
  promoteBlockedReason: promoteBlocked,
  onRename,
  onDelete,
  onPromote,
}: {
  name: string | null;
  metaText: string;
  leading?: React.ReactNode;
  promoted: boolean;
  busy: boolean;
  promoting: boolean;
  promoteBlockedReason: string | null;
  onRename: () => void;
  onDelete: () => void;
  onPromote: () => void;
}) {
  return (
    <PanelHeader
      title={name === null ? <span className={cn(skeletonClass, "block h-4 w-32")} /> : name}
      leading={leading}
      meta={<span className={cn("min-w-0 truncate", CAPTION_CLASS)}>{metaText}</span>}
      actions={
        <>
          <Button
            color="default"
            variant="text"
            size="small"
            disabled={name === null || promoted || busy}
            icon={<EditOutlined />}
            title={promoted ? "已提升，内容已冻结" : "重命名"}
            aria-label="重命名"
            onClick={onRename}
          />
          <Button
            color="default"
            variant="text"
            size="small"
            disabled={name === null || busy}
            icon={<DeleteOutlined />}
            title="删除副大纲"
            aria-label="删除副大纲"
            onClick={onDelete}
          />
          <Button
            type="primary"
            size="small"
            icon={<ExportOutlined />}
            loading={promoting}
            disabled={promoteBlocked !== null}
            title={promoteBlocked ?? "提升为主大纲"}
            aria-label="提升为主大纲"
            onClick={onPromote}
          />
        </>
      }
      className="-mx-6"
      insetClassName="px-6"
    />
  );
}

export function DeductionDraftDetail({
  draftId,
  availableDrafts,
  leading,
  onMutated,
  onDeleted,
}: {
  draftId: string;
  availableDrafts?: ReadonlyArray<{ id: string; name: string }>;
  leading?: React.ReactNode;
  onMutated: () => void;
  onDeleted: () => void;
}) {
  const [snapshot, setSnapshot] = useState<DeductionDraftSnapshot | null>(null);
  const [failed, setFailed] = useState(false);
  const [tick, setTick] = useState(0);
  const [form, setForm] = useState<{ draftId: string; chapters: DeductionDraftChapterForm[] } | null>(
    null,
  );
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [promoting, setPromoting] = useState(false);
  const [promoteRes, setPromoteRes] = useState<DeductionPromoteRes | null>(null);
  const [promoteError, setPromoteError] = useState<PromoteFailure | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const outline = useProjectStore((s) => s.outline);

  const load = useCallback(async () => {
    try {
      const res = await getDeductionDraft(draftId);
      setSnapshot({ draft: res.draft, inherited: res.inherited });
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [draftId]);

  useEffect(() => {
    void load();
  }, [load, tick]);
  useDataRefresh(() => setTick((t) => t + 1));

  useEffect(() => {
    if (snapshot === null) return;
    const next = snapshot.draft;
    setForm((prev) => {
      if (prev === null || prev.draftId !== next.id) {
        return { draftId: next.id, chapters: deductionDraftChaptersForm(next) };
      }
      if (deductionDraftDirty(next.chapters, prev.chapters)) return prev;
      return { draftId: next.id, chapters: deductionDraftChaptersForm(next) };
    });
  }, [snapshot]);

  const draft = snapshot?.draft ?? null;
  const inherited = snapshot?.inherited ?? null;
  const readOnly = draft !== null && isDraftPromoted(draft);
  const anchor = draft?.anchor ?? null;
  const upstreamDraftName =
    anchor !== null && anchor.kind === "draft"
      ? (availableDrafts?.find((one) => one.id === anchor.draft_id)?.name ?? null)
      : null;
  const chapters = form?.chapters ?? [];
  const dirty = useMemo(
    () => (draft === null || form === null ? false : deductionDraftDirty(draft.chapters, form.chapters)),
    [draft, form],
  );
  const promoteResult = useMemo(
    () => (promoteRes === null ? null : promoteResultView(promoteRes, outline)),
    [promoteRes, outline],
  );
  const promoteBlocked = promoteBlockedReason({
    loaded: draft !== null && inherited !== null,
    promoted: readOnly,
    anchorBroken: inherited?.broken === true,
  });

  const confirmDiscard = useCallback(async (): Promise<boolean> => {
    if (!dirty) return true;
    return useUiStore.getState().confirm({
      title: "放弃未保存的修改？",
      description: "这份副大纲有未保存的编辑，离开后将丢失",
    });
  }, [dirty]);
  useUnsavedGuard(dirty && !readOnly, confirmDiscard);

  const handleSave = async (): Promise<void> => {
    if (draft === null || form === null || saving || readOnly) return;
    if (form.chapters.some((chapter) => chapter.title.trim() === "")) {
      setSaveError("章标题不能为空");
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      const res = await updateDeductionDraft(draftId, {
        chapters: deductionDraftPatchChapters(form.chapters),
      });
      setSnapshot((prev) => (prev === null ? prev : { ...prev, draft: res.draft }));
      setForm({ draftId: res.draft.id, chapters: deductionDraftChaptersForm(res.draft) });
      useUiStore.getState().showToast("已保存");
      onMutated();
    } catch (err) {
      setSaveError(err instanceof ApiError ? err.message : "保存失败，请重试");
      void load();
    } finally {
      setSaving(false);
    }
  };

  const handlePromote = async (): Promise<void> => {
    if (draft === null || promoting || readOnly || promoteBlocked !== null) return;
    if (!(await confirmDiscard())) return;
    if (!(await useUiStore.getState().confirm(PROMOTE_CONFIRM))) return;
    setPromoting(true);
    setPromoteError(null);
    try {
      const res = await promoteDeductionDraft(draftId);
      setPromoteRes(res);
      useUiStore.getState().showToast("已提升到主大纲");
      onMutated();
      await load();
      void useProjectStore.getState().loadOutline({ withMetadata: false });
    } catch (err) {
      setPromoteError(promoteFailure(err));
    } finally {
      setPromoting(false);
    }
  };

  return (
    <>
      <DeductionDraftHeader
        name={draft?.name ?? null}
        metaText={
          draft === null || inherited === null
            ? ""
            : draftAnchorText(draft.anchor, inherited, upstreamDraftName)
        }
        leading={leading}
        promoted={readOnly}
        busy={saving || promoting}
        promoting={promoting}
        promoteBlockedReason={promoteBlocked}
        onRename={() => setRenaming(true)}
        onDelete={() => setDeleting(true)}
        onPromote={() => void handlePromote()}
      />

      {failed && (
        <ErrorBanner message="副大纲加载失败" onRetry={() => setTick((t) => t + 1)} />
      )}

      {draft === null || inherited === null ? (
        failed ? null : (
          <div className="flex flex-col gap-3">
            {Array.from({ length: 3 }, (_, i) => (
              <div key={i} className={cn(skeletonClass, "h-32")} />
            ))}
          </div>
        )
      ) : (
        <DeductionDraftForm
          draft={draft}
          inherited={inherited}
          upstreamDraftName={upstreamDraftName}
          chapters={chapters}
          readOnly={readOnly}
          dirty={dirty}
          saving={saving}
          saveError={saveError}
          promoting={promoting}
          promoteBlockedReason={promoteBlocked}
          promoteError={promoteError}
          promoteResult={promoteResult}
          onPromote={() => void handlePromote()}
          onChangeChapter={(index, next) =>
            setForm((prev) =>
              prev === null
                ? prev
                : { ...prev, chapters: prev.chapters.map((one, i) => (i === index ? next : one)) },
            )
          }
          onRemoveChapter={(index) =>
            setForm((prev) =>
              prev === null ? prev : { ...prev, chapters: prev.chapters.filter((_, i) => i !== index) },
            )
          }
          onSave={() => void handleSave()}
        />
      )}

      {renaming && draft !== null && (
        <DeductionRenameDialog
          title="重命名副大纲"
          initialName={draft.name}
          onOpenChange={setRenaming}
          onSubmit={async (name) => {
            const res = await updateDeductionDraft(draftId, { name });
            setSnapshot((prev) => (prev === null ? prev : { ...prev, draft: res.draft }));
            useUiStore.getState().showToast("已重命名");
            onMutated();
          }}
        />
      )}

      {deleting && (
        <ConfirmDialog
          title="删除副大纲"
          description={`删除「${draft?.name ?? ""}」？这份副大纲会物理删除，不可恢复；已提升到主大纲的章不受影响。`}
          confirmLabel="删除"
          danger
          onConfirm={async () => {
            await deleteDeductionDraft(draftId);
            useUiStore.getState().showToast("已删除副大纲");
            onMutated();
            onDeleted();
          }}
          onClose={() => setDeleting(false)}
        />
      )}
    </>
  );
}