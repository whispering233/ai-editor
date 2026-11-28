// 副大纲详情（DESIGN.md `deduction-page`「副大纲详情」；端点 = docs/api/140-api-deduction.md「副大纲」）。
//
// 三段：
// - **继承段**（只读 `SectionCard`「起点之前的章」）：服务端现读的上下文（draft 不存内容），
//   不给编辑入口；锚点破损（上游 draft 已删 / 章已 purge）时**整段换 `error-banner`**；
// - **生成章列表**：每章一张 `SectionCard`（标题 `Input` + 摘要 `TextArea` + `function` / `tension` / `TagsEditor`），
//   章可删（PATCH 的部分合并：缺省的章 = 删除）；
// - **操作**：保存（唯一 primary）+ 提升为主大纲（页头同一动作的次要入口）。
//
// **提升的反馈**（DESIGN.md 同节「提升的反馈」）：成功后页头下方给结果条（`SectionCard`「已落地」
// + 落地清单 + 卷名，连带提升上游时列出整条链），**不自动跳转**；失败只在同一位置给 `error-banner`
// （锚点破损 / 祖先卷在回收站额外指路大纲页，其余给重试），**页面不转只读**（`promotedAt` 没变）。
// 结果条的数据全部来自 promote 响应（`promoted[]` 链清单 + `nodes` 章标题），章号 / 卷名按重拉后的大纲树派生
//（见 `lib/deduction-promote`）。
//
// **已提升（`promotedAt` 非空）→ 整页只读**：字段逐个 `disabled`、删除按钮不渲染、页头一行说明——
// 服务端对已提升 draft 的 PATCH 一律 400 `DEDUCTION_DRAFT_PROMOTED`（否则改完会与 `outline.json`
// 里同 id 的副本静默分叉），所以界面上也不留能改的入口。提升成功后**靠重拉 draft 拿到 `promotedAt`**
// （不硬改本地态），只读态因此与幂等命中 / 别处刷新同一口径。
//
// 未保存守卫：`useUnsavedGuard(dirty, confirm)`（**唯一入口**，不得直连旧 `useLeaveGuard` / `useBackGuard`）。
// 本组件就是「持有脏表单的叶子」——表单状态在本组件里，所以注册者恒为它，页面壳不代注册。
// dirty 判定 = `lib/deduction-draft` 的 `deductionDraftDirty`（与保存提交同一份归一）。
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

/** 提示行（caption 档，`caption-text` 契约） */
const CAPTION_CLASS = "text-xs text-muted-foreground";
/** 字段块 / 字段标签 */
const FIELD_CLASS = "flex flex-col gap-1";
const FIELD_LABEL_CLASS = "text-sm font-medium text-foreground";

/** 详情快照（本组件由壳按 `draftId` 重挂，快照不跨副大纲） */
interface DeductionDraftSnapshot {
  draft: DeductionDraft;
  inherited: DeductionInherited;
}

/** 叙事功能下拉（枚举复用章字段；**不提供清除档**——PATCH 未传 = 保留原值，见 lib/deduction-draft 文件头） */
const FUNCTION_OPTIONS = CHAPTER_FUNCTIONS.map((value) => ({
  value,
  label: CHAPTER_FUNCTION_LABEL[value],
}));

/** 张力度下拉（同上） */
const TENSION_OPTIONS = CHAPTER_TENSIONS.map((value) => ({
  value,
  label: CHAPTER_TENSION_LABEL[value],
}));

/** 一章的编辑卡（只受 `readOnly` 影响：已提升时字段全 disabled、删除按钮不渲染） */
function DraftChapterCard({
  index,
  chapter,
  readOnly,
  onChange,
  onRemove,
}: {
  /** 落地序（1-based 展示为「第N章」，序号由表单顺序派生，不允许改） */
  index: number;
  chapter: DeductionDraftChapterForm;
  readOnly: boolean;
  onChange: (next: DeductionDraftChapterForm) => void;
  /** 不传 = 不渲染删除入口（已提升） */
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
  /** 上游副大纲名（`anchor.kind === "draft"` 时进页头文案；列表没拉到传 `null`） */
  upstreamDraftName: string | null;
  chapters: DeductionDraftChapterForm[];
  /** 已提升 = 整页只读 */
  readOnly: boolean;
  /** 表单是否与基线不同（保存按钮的可用性） */
  dirty: boolean;
  saving: boolean;
  saveError: string | null;
  /** 提升在途（按钮只给 `loading`，不再叠 `disabled`） */
  promoting: boolean;
  /** 提升不可点的理由（`null` = 可点；已提升 / 起点失效 / 详情未到） */
  promoteBlockedReason: string | null;
  /** 上次提升的失败面（页头下方的错误条；成功 / 未提过 = `null`） */
  promoteError: PromoteFailure | null;
  /** 提升成功后重放的结果条（`alreadyPromoted` 命中时同样渲染） */
  promoteResult: PromoteResultView | null;
  onChangeChapter: (index: number, next: DeductionDraftChapterForm) => void;
  onRemoveChapter: (index: number) => void;
  onSave: () => void;
  /** 提升（确认与请求在容器；重试按钮也走它） */
  onPromote: () => void;
}

/**
 * 结果条（DESIGN.md「提升的反馈」）：落地清单每行 `第N章 标题`，点行跳 `#/outline/:id`；
 * 连带提升了上游副大纲时再列整条链（链首 → 本 draft，每段一行：副大纲名 + 落地章数）。
 * 不渲染「本次 / 上次」之类差异——幂等命中与首次提升的结果必须长得一样。
 */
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

/** 详情三段的内容体（页头在容器里：它要承载动作组；本层供 SSR 走查） */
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
  /** 继承段只展示章（卷只是层级背景，不占行；行序 = 链上顺序） */
  const inheritedChapters = inherited.nodes.filter((node) => node.type === "chapter");

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
      {/* 提升的失败面：页头下方的第一条（指路链接 / 重试二选一，判定在 lib/deduction-promote 的 `kind`） */}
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
            // 已提升：不渲染删除入口（服务端也会 400）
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

/**
 * 副大纲工作台页头（`PanelHeader`）：名字 + 继承文案 + 动作组 `[重命名] [删除] [提升]`。
 * 已提升 → 重命名禁用（服务端对已提升 draft 的任意 PATCH 都 400）、提升禁用；删除仍可（manifest 已落大纲）。
 * 起点失效 → 提升禁用（`title` 给理由）；重命名 / 删除不受影响。
 */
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
  /** `null` = 详情未到（标题给骨架条，几何不跳） */
  name: string | null;
  metaText: string;
  leading?: React.ReactNode;
  /** 已提升（整页只读） */
  promoted: boolean;
  /** 在途（保存 / 提升）：重命名与删除的禁用判据 */
  busy: boolean;
  /** 提升在途（只给 `loading`，不再叠 `disabled`） */
  promoting: boolean;
  /** 提升不可点的理由（`null` = 可点） */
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

/**
 * 副大纲详情容器：拉 `GET /deduction/drafts/:id`（详情 + 继承段），持有表单状态与未保存守卫，
 * 页头给 `[重命名] [删除] [提升]`；提升的确认 / 请求 / 结果面都收在这里（页面只做编排）。
 */
export function DeductionDraftDetail({
  draftId,
  availableDrafts,
  leading,
  onMutated,
  onDeleted,
}: {
  draftId: string;
  /** rail 里的副大纲列表（`anchor.kind === "draft"` 时用它反查上游名字，进页头文案） */
  availableDrafts?: ReadonlyArray<{ id: string; name: string }>;
  /** 标题行最左的 rail 展开钮（rail 收起时） */
  leading?: React.ReactNode;
  /** 改名 / 保存 / 删除成功（rail 的 `N 章` 与名称跟着收敛） */
  onMutated: () => void;
  /** 副大纲已删除（壳据此回 `#/deduction`） */
  onDeleted: () => void;
}) {
  const [snapshot, setSnapshot] = useState<DeductionDraftSnapshot | null>(null);
  const [failed, setFailed] = useState(false);
  const [tick, setTick] = useState(0);
  /** 表单（`draftId` 也记在里面：换副大纲重挂时清空，同 id 重拉时按 dirty 决定是否跟随） */
  const [form, setForm] = useState<{ draftId: string; chapters: DeductionDraftChapterForm[] } | null>(
    null,
  );
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [promoting, setPromoting] = useState(false);
  /** 提升响应（原始响应体；视图由它 + 大纲树派生，树重拉后编号自动跟上） */
  const [promoteRes, setPromoteRes] = useState<DeductionPromoteRes | null>(null);
  const [promoteError, setPromoteError] = useState<PromoteFailure | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  /** 大纲树（章号 / 卷名的唯一来源；提升成功后重拉一次） */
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

  // 表单 ↔ 基线：首次（或换了副大纲）强制同步；同 id 重拉时**脏表单保留**（外部改动不覆盖手上未保存的编辑）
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
  /** 上游副大纲名（锚点 = 副大纲的生成章时才有；rail 还没拉到时为 `null`） */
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
  /** 结果条视图（响应 + 大纲树：树一变，章号 / 卷名跟着变，不需要在 action 里拼字符串） */
  const promoteResult = useMemo(
    () => (promoteRes === null ? null : promoteResultView(promoteRes, outline)),
    [promoteRes, outline],
  );
  /** 提升不可点的理由（两个入口同一判据） */
  const promoteBlocked = promoteBlockedReason({
    loaded: draft !== null && inherited !== null,
    promoted: readOnly,
    anchorBroken: inherited?.broken === true,
  });

  /** 未保存守卫：**叶子自注册**（持有脏表单的组件是唯一注册者） */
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
    // 章标题必填（服务端 `title` min(1)）：就地拦下，不留必定 400 的保存入口
    if (form.chapters.some((chapter) => chapter.title.trim() === "")) {
      setSaveError("章标题不能为空");
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      // 部分合并：整份传回去（缺省的章 = 删除），基线随服务端响应前移 ⇒ dirty 立即归零
      const res = await updateDeductionDraft(draftId, {
        chapters: deductionDraftPatchChapters(form.chapters),
      });
      setSnapshot((prev) => (prev === null ? prev : { ...prev, draft: res.draft }));
      setForm({ draftId: res.draft.id, chapters: deductionDraftChaptersForm(res.draft) });
      useUiStore.getState().showToast("已保存");
      onMutated();
    } catch (err) {
      // 已提升 / 被删等竞态：错误照常呈现，并重拉一次让只读态 / 空态收敛
      setSaveError(err instanceof ApiError ? err.message : "保存失败，请重试");
      void load();
    } finally {
      setSaving(false);
    }
  };

  /**
   * 提升：二次确认（纯追加语义）→ `POST /drafts/:id/promote`。
   * - 成功后重拉 draft（`promotedAt` 非空 ⇒ 整页转只读）与大纲树（结果条的章号 / 卷名），**不跳转**；
   * - 失败只落错误条：`promotedAt` 没变 ⇒ 页面仍可编辑（不硬改本地只读态）。
   */
  const handlePromote = async (): Promise<void> => {
    // 在途闸门：antd 的 loading 已阻断点击，这里是第二道（同一请求不发两次）
    if (draft === null || promoting || readOnly || promoteBlocked !== null) return;
    if (!(await confirmDiscard())) return; // 未保存守卫：带脏表单提升先问一次
    if (!(await useUiStore.getState().confirm(PROMOTE_CONFIRM))) return;
    setPromoting(true);
    setPromoteError(null);
    try {
      const res = await promoteDeductionDraft(draftId);
      // `alreadyPromoted: true`（幂等命中）走同一条路：结果条一致地展示，不当错误、不提示「已提升过」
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