// 项目概览页的故事卡（`#/overview` 的唯一 hero 卡）：三个书级字段的只读摘要 + 整卡编辑。
// 契约 = `docs/ui/DESIGN.md` §「项目概览页」；字段语义 = `docs/design/10-data-model.md` §17。
//
// 三条要点：
// - **只发变更键**：保存走 `lib/overview.ts` 的 `storyPatch`（patch 语义，三键都未改不发请求）；
//   字段留空 + 保存 = 清空（空串是显式写）。
// - **草稿 dirty 时**：卡头 `SaveStatus`、`Ctrl/Cmd + S` 走注册栈、离开页面由 `useUnsavedGuard` 兜底。
// - **保存失败不丢草稿**：`SaveError` 落在卡底（含 `logline` / `premise` 命中在途对话的 409 `CHAT_BUSY`）。
import { useEffect, useState } from "react";
import { Button, Input } from "antd";
import { EditOutlined } from "@ant-design/icons";
import {
  MAX_PROJECT_LOGLINE_CHARS,
  MAX_PROJECT_PREMISE_CHARS,
  MAX_PROJECT_STORY_CONCEPT_CHARS,
} from "@whispering233/ai-editor-shared";
import { SectionCard } from "@/components/ui/section-card";
import { RefChip } from "@/components/ui/ref-chip";
import { Field } from "@/components/ui/field";
import { SaveError } from "@/components/ui/save-error";
import { SaveStatus } from "@/components/ui/save-status";
import { useSaveShortcut } from "@/lib/save-shortcut";
import { useUnsavedGuard } from "@/hooks/use-unsaved-guard";
import {
  PREMISE_CLAMP_LINES,
  STORY_CONCEPT_CLAMP_LINES,
  storyDraftDirty,
  storyNeedsExpand,
  storyPatch,
} from "@/lib/overview";
import type { StoryFields } from "@/lib/overview";
import { useProjectStore } from "@/stores/project";
import { useUiStore } from "@/stores/ui";

/** 「展开 / 收起」的内联弱动作形态 = ref-chip（展开类动作共用的 `tone="primary"` + `ariaExpanded`） */
const EXPAND_CHIP_CLASS = "mt-1 text-xs";

export interface StoryCardProps {
  /** 服务端当前值（配置侧 camelCase）——草稿的基线 */
  baseline: StoryFields;
  className?: string;
}

export function StoryCard({ baseline, className }: StoryCardProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<StoryFields>(baseline);
  const [premiseExpanded, setPremiseExpanded] = useState(false);
  const [conceptExpanded, setConceptExpanded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // 未编辑时草稿跟随服务端值（保存后重拉 / AI 或其它入口改了配置都会同步过来）
  useEffect(() => {
    if (!editing) setDraft(baseline);
  }, [editing, baseline.logline, baseline.premise, baseline.storyConcept]);

  const dirty = storyDraftDirty(baseline, draft);

  /** 未保存守卫：**叶子自注册**（持有脏草稿的组件是唯一注册者），确认框走 ui store 的受控 `ConfirmDialog` */
  async function confirmDiscard(): Promise<boolean> {
    if (!dirty) return true;
    return useUiStore.getState().confirm({
      title: "放弃未保存的修改？",
      description: "故事卡上的修改尚未保存，离开后将丢失",
    });
  }
  useUnsavedGuard(dirty, confirmDiscard);

  /** 保存：只提交变更键；成功后重拉配置（服务端是事实源）并退出编辑态。失败保留草稿 */
  async function handleSave(): Promise<boolean> {
    if (!editing || saving) return false;
    const patch = storyPatch(baseline, draft);
    if (Object.keys(patch).length === 0) {
      setEditing(false);
      setSaveError(null);
      return true;
    }
    setSaving(true);
    setSaveError(null);
    try {
      await useProjectStore.getState().updateConfig(patch);
      setEditing(false);
      return true;
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "保存失败");
      return false;
    } finally {
      setSaving(false);
    }
  }
  useSaveShortcut(handleSave, editing);

  const saveState = saving ? "saving" : dirty ? "pending" : "idle";

  function startEditing(): void {
    setDraft(baseline);
    setSaveError(null);
    setEditing(true);
  }

  function cancelEditing(): void {
    setDraft(baseline);
    setSaveError(null);
    setEditing(false);
  }

  return (
    <SectionCard
      title="故事"
      className={className}
      action={
        <div className="flex items-center gap-3">
          <SaveStatus state={saveState} />
          {!editing && (
            <Button
              color="default"
              variant="text"
              size="small"
              icon={<EditOutlined />}
              onClick={startEditing}
              title="编辑故事三字段"
              aria-label="编辑故事三字段"
            />
          )}
        </div>
      }
    >
      {editing ? (
        <>
          <Field label="一句话主线" id="story-logline" className="mb-3">
            <Input
              id="story-logline"
              value={draft.logline}
              placeholder="一句话说清这本书讲什么"
              onChange={(event) => {
                setDraft((prev) => ({ ...prev, logline: event.target.value }));
              }}
            />
            <p className="mt-1 text-xs tabular-nums text-muted-foreground">
              {draft.logline.length} / {MAX_PROJECT_LOGLINE_CHARS}
            </p>
          </Field>
          <Field label="故事前提" id="story-premise" className="mb-3">
            <Input.TextArea
              id="story-premise"
              rows={4}
              value={draft.premise}
              placeholder="例：一个不愿继承家业的铸剑师，被迫在亡国前夜交出最后一把剑。"
              onChange={(event) => {
                setDraft((prev) => ({ ...prev, premise: event.target.value }));
              }}
            />
            <p className="mt-1 text-xs tabular-nums text-muted-foreground">
              {draft.premise.length} / {MAX_PROJECT_PREMISE_CHARS}
            </p>
          </Field>
          <Field label="故事构思" id="story-concept">
            <Input.TextArea
              id="story-concept"
              rows={6}
              value={draft.storyConcept}
              placeholder="作者自用的长文构思（不进提示）"
              onChange={(event) => {
                setDraft((prev) => ({ ...prev, storyConcept: event.target.value }));
              }}
            />
            <p className="mt-1 text-xs tabular-nums text-muted-foreground">
              {draft.storyConcept.length} / {MAX_PROJECT_STORY_CONCEPT_CHARS}
            </p>
          </Field>
          <div className="mt-3 flex items-center justify-end gap-2">
            <Button size="small" onClick={cancelEditing} disabled={saving}>
              取消
            </Button>
            <Button
              size="small"
              type="primary"
              loading={saving}
              disabled={saving || !dirty}
              onClick={() => void handleSave()}
            >
              保存
            </Button>
          </div>
        </>
      ) : (
        <div className="space-y-3">
          <div>
            <p className="text-xs text-muted-foreground">一句话主线</p>
            {baseline.logline === "" ? (
              <p className="text-sm text-muted-foreground">还没有填</p>
            ) : (
              <p className="truncate text-sm text-foreground" title={baseline.logline}>
                {baseline.logline}
              </p>
            )}
          </div>
          <div>
            <p className="text-xs text-muted-foreground">故事前提</p>
            {baseline.premise === "" ? (
              <p className="text-sm text-muted-foreground">还没有填</p>
            ) : (
              <>
                <p
                  className={
                    premiseExpanded ? "text-sm whitespace-pre-wrap text-foreground" : "line-clamp-4 text-sm text-foreground"
                  }
                >
                  {baseline.premise}
                </p>
                {storyNeedsExpand(baseline.premise, PREMISE_CLAMP_LINES) && (
                  <RefChip
                    tone="primary"
                    ariaExpanded={premiseExpanded}
                    className={EXPAND_CHIP_CLASS}
                    onClick={() => setPremiseExpanded((on) => !on)}
                  >
                    {premiseExpanded ? "收起" : "展开"}
                  </RefChip>
                )}
              </>
            )}
          </div>
          <div>
            <p className="text-xs text-muted-foreground">故事构思</p>
            {baseline.storyConcept === "" ? (
              <p className="text-sm text-muted-foreground">还没有填</p>
            ) : (
              <>
                <p
                  className={
                    conceptExpanded ? "text-sm whitespace-pre-wrap text-foreground" : "line-clamp-1 text-sm text-foreground"
                  }
                >
                  {baseline.storyConcept}
                </p>
                {storyNeedsExpand(baseline.storyConcept, STORY_CONCEPT_CLAMP_LINES) && (
                  <RefChip
                    tone="primary"
                    ariaExpanded={conceptExpanded}
                    className={EXPAND_CHIP_CLASS}
                    onClick={() => setConceptExpanded((on) => !on)}
                  >
                    {conceptExpanded ? "收起" : "展开"}
                  </RefChip>
                )}
              </>
            )}
          </div>
        </div>
      )}
      {saveError !== null && <SaveError className="mt-2">{saveError}</SaveError>}
    </SectionCard>
  );
}
