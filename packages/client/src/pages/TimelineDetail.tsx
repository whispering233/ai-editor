import { useEffect, useState } from "react";
import { Button, Input, Select } from "antd";
import { formatTimestamp, MAX_ENTITY_LIST_LIMIT, MAX_ENTITY_NAME_CHARS, type EntitySummary } from "@whispering233/ai-editor-shared";
import { PageHeader } from "@/components/ui/page-header";
import { SaveStatus } from "@/components/ui/save-status";
import { EmptyState } from "@/components/ui/empty-state";
import { Popover } from "@/components/ui/popover";
import { RefChip } from "@/components/ui/ref-chip";
import { OutlineNodeSelect } from "../components/entity/outline-node-select";
import { SectionCard } from "@/components/ui/section-card";
import { SkeletonBlock } from "@/components/ui/skeleton-block";
import { skeletonClass } from "@/lib/styles";
import { cn } from "@/lib/utils";
import {
  ApiError,
  CLIENT_NETWORK_ERROR,
  createRelation,
  deleteEntity,
  deleteRelation,
  getEntityDetail,
  listEntities,
  moveEntityEventTo,
  updateEntity,
  type EntityDetailRes,
  type RelationSummaryItem,
} from "../lib/api";
import {
  applyTagSuggestion,
  buildEventDetailPatch,
  collectEventTags,
  eventFormFromDetail,
  suggestTags,
  type EventDetailForm,
} from "../lib/timeline";
import {
  buildOccursRelationBody,
  occursInRelations,
  mountedTimepointId,
} from "../lib/timeline-detail";
import { flattenTree } from "../lib/outline-tree";
import { relationTypeLabel } from "../lib/entity-detail";
import { useUnsavedGuard } from "../hooks/use-unsaved-guard";
import { ConfirmDialog } from "../components/outline/dialogs";
import { TagSuggest } from "../components/timeline/TagSuggest";
import { navigate } from "../hooks/use-route";
import { useSaveShortcut } from "../lib/save-shortcut";
import { useDataRefresh } from "../hooks/use-data-refresh";
import { useProjectStore } from "../stores/project";
import { useUiStore } from "../stores/ui";
import { SaveError } from "@/components/ui/save-error";
import { ErrorBanner } from "@/components/ui/error-banner";
import { Field } from "@/components/ui/field";

export default function TimelineDetail({ id }: { id: string }) {
  const [detail, setDetail] = useState<EntityDetailRes | null>(null);
  const [loading, setLoading] = useState(false);
  const [notFound, setNotFound] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [form, setForm] = useState<EventDetailForm | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [relationOpen, setRelationOpen] = useState(false);
  const [relNodeId, setRelNodeId] = useState("");
  const [relError, setRelError] = useState<string | null>(null);
  const [relSubmitting, setRelSubmitting] = useState(false);
  const [deleteRelationTarget, setDeleteRelationTarget] = useState<RelationSummaryItem | null>(
    null,
  );
  const [tagPool, setTagPool] = useState<string[]>([]);
  const [timepoints, setTimepoints] = useState<EntitySummary[] | null>(null);
  const [events, setEvents] = useState<EntitySummary[] | null>(null);
  const [mountDataFailed, setMountDataFailed] = useState(false);
  const [mountSaving, setMountSaving] = useState(false);
  const [mountError, setMountError] = useState<string | null>(null);

  async function loadTagPool(): Promise<void> {
    try {
      const res = await listEntities("event", { limit: MAX_ENTITY_LIST_LIMIT });
      setTagPool(collectEventTags(res.items));
    } catch {
      setTagPool([]);
    }
  }

  async function loadMountData(): Promise<void> {
    setMountDataFailed(false);
    try {
      const [tpRes, evRes] = await Promise.all([
        listEntities("timepoint", {}),
        listEntities("event", { limit: MAX_ENTITY_LIST_LIMIT }),
      ]);
      setTimepoints(tpRes.items);
      setEvents(evRes.items);
    } catch {
      setTimepoints(null);
      setEvents(null);
      setMountDataFailed(true);
    }
  }

  useEffect(() => {
    void loadTagPool();
    void loadMountData();
  }, []);

  const outline = useProjectStore((s) => s.outline);
  const nodeOptions = flattenTree(outline?.children ?? []);

  async function loadDetail() {
    setLoading(true);
    setLoadError(null);
    setNotFound(false);
    try {
      const res = await getEntityDetail("event", id);
      setDetail(res);
      setForm(eventFormFromDetail(res));
    } catch (err) {
      setDetail(null);
      setForm(null);
      if (err instanceof ApiError && err.code === "ENTITY_NOT_FOUND") {
        setNotFound(true);
      } else {
        setLoadError(err instanceof ApiError ? err.code : CLIENT_NETWORK_ERROR);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadDetail();
  }, [id]);

  useDataRefresh(() => {
    void loadDetail();
    void loadTagPool();
    void loadMountData();
  });

  useEffect(() => {
    if (useProjectStore.getState().outline === null && useProjectStore.getState().config !== null) {
      void useProjectStore.getState().loadOutline();
    }
  }, []);

  const dirty =
    detail !== null &&
    form !== null &&
    buildEventDetailPatch({ name: detail.name, data: detail.data }, form) !== null;

  async function confirmDiscard(): Promise<boolean> {
    if (!dirty) return true;
    return useUiStore.getState().confirm({
      title: "放弃未保存的修改？",
      description: "当前事件的修改尚未保存，离开后将丢失",
    });
  }
  useUnsavedGuard(dirty, confirmDiscard);

  const saveState = saving ? "saving" : dirty ? "pending" : savedAt !== null ? "saved" : "idle";

  async function handleSave() {
    if (!detail || !form || saving) return false;
    const patch = buildEventDetailPatch({ name: detail.name, data: detail.data }, form);
    if (patch === null) {
      useUiStore.getState().showToast("没有变更");
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      await updateEntity("event", id, patch);
      useUiStore.getState().showToast("已保存");
      setSavedAt(new Date());
      await loadDetail();
    } catch (err) {
      if (err instanceof ApiError && err.code === "ENTITY_NOT_FOUND") {
        setNotFound(true);
        return false;
      }
      setSaveError(err instanceof ApiError ? err.message : "保存失败，请重试");
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function handleMountChange(nextTimepointId: string) {
    if (!detail || mountSaving || !timepoints || !events) return;
    const current = mountedTimepointId(detail.relations, id);
    if (nextTimepointId === (current ?? "")) return;
    const idx = events.findIndex((ev) => ev.id === id);
    const order = idx === -1 ? events.length : idx;
    setMountSaving(true);
    setMountError(null);
    try {
      await moveEntityEventTo(id, {
        timepoint_id: nextTimepointId === "" ? null : nextTimepointId,
        order,
      });
      useUiStore.getState().showToast(nextTimepointId === "" ? "已移出挂载" : "已更新挂载时间点");
      await loadDetail();
    } catch (err) {
      if (err instanceof ApiError && err.code === "ENTITY_NOT_FOUND") {
        setNotFound(true);
        return;
      }
      setMountError(err instanceof ApiError ? err.message : "挂载保存失败，请重试");
    } finally {
      setMountSaving(false);
    }
  }

  async function handleAddRelation() {
    if (relNodeId === "" || relSubmitting) return;
    setRelSubmitting(true);
    setRelError(null);
    try {
      await createRelation(buildOccursRelationBody(id, relNodeId));
      useUiStore.getState().showToast("已关联大纲节点");
      setRelationOpen(false);
      await loadDetail();
    } catch (err) {
      if (err instanceof ApiError && err.code === "RELATION_EXISTS") {
        setRelError("这条关系已经存在");
        return;
      }
      setRelError(err instanceof ApiError ? err.message : "关联失败，请重试");
    } finally {
      setRelSubmitting(false);
    }
  }

  async function handleDeleteRelation() {
    if (!deleteRelationTarget) return;
    try {
      await deleteRelation(deleteRelationTarget.id);
      useUiStore.getState().showToast("已取消关联");
      setDeleteRelationTarget(null);
      await loadDetail();
    } catch (err) {
      throw err;
    }
  }

  async function handleDelete() {
    if (!detail) return;
    try {
      const res = await deleteEntity("event", id);
      const parts: string[] = [];
      if (res.cascaded.relations > 0) parts.push(`${res.cascaded.relations} 条关联`);
      if (res.cascaded.deltas > 0) parts.push(`${res.cascaded.deltas} 条变更记录`);
      useUiStore
        .getState()
        .showToast(
          `已移入回收站，可随时还原${parts.length > 0 ? `（含 ${parts.join("、")}）` : ""}`,
        );
      navigate("/timeline");
    } catch (err) {
      useUiStore
        .getState()
        .showToast(err instanceof ApiError ? err.message : "删除失败，请重试", "error");
    }
  }

  useSaveShortcut(() => handleSave(), detail !== null && form !== null);

  if (notFound) {
    return (
      <section>
        <EmptyState
          padding="lg"
          action={
            <div className="flex justify-center gap-2">
              <Button href="#/trash">去回收站</Button>
              <Button onClick={() => navigate("/timeline")}>返回列表</Button>
            </div>
          }
        >
          该事件不存在或已被删除
        </EmptyState>
      </section>
    );
  }

  const occurring = detail === null ? [] : occursInRelations(detail.relations, id);
  const tagSuggestions = form === null ? [] : suggestTags(form.tagsInput, tagPool);

  function pickTag(tag: string) {
    setForm((f) => (f ? { ...f, tagsInput: applyTagSuggestion(f.tagsInput, tag) } : f));
  }

  return (
    <section>
      <PageHeader
        title={detail?.name ?? "…"}
        truncateTitle
        action={
          <>
            <Button onClick={() => void handleSave()} disabled={!detail || !dirty || saving}>
              {saving ? "保存中…" : "保存"}
            </Button>
            <Button danger disabled={!detail} onClick={() => void handleDelete()}>
              移入回收站
            </Button>
          </>
        }
        description={
          detail ? (
            <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
              <span className="min-w-0 truncate">
                创建于 {formatTimestamp(detail.createdAt)} · 更新于 {formatTimestamp(detail.updatedAt)}
              </span>
              <SaveStatus state={saveState} savedAt={savedAt} />
            </div>
          ) : undefined
        }
      />

      {loading && !detail && (
        <div className="flex flex-col gap-4">
          <SkeletonBlock rows={5} />
          <SkeletonBlock />
        </div>
      )}

      {!loading && !detail && loadError !== null && (
        <ErrorBanner
          message={
            loadError === CLIENT_NETWORK_ERROR
              ? "无法连接服务，请确认 ai-editor 服务已启动。"
              : "详情加载失败，请重试。"
          }
          onRetry={() => void loadDetail()}
        />
      )}

      {detail && form && (
        <div className="flex flex-col gap-4">
          <SectionCard title="基础信息">
            <div className="flex flex-col gap-3">
              <Field label="名称（必填）" id="event-edit-name">
                <Input
                  id="event-edit-name"
                  value={form.name}
                  onChange={(e) => setForm((f) => (f ? { ...f, name: e.target.value } : f))}
                  maxLength={MAX_ENTITY_NAME_CHARS}
                />
              </Field>
              <Field label="描述" id="event-edit-desc">
                <Input.TextArea
                  id="event-edit-desc"
                  value={form.description}
                  onChange={(e) => setForm((f) => (f ? { ...f, description: e.target.value } : f))}
                  rows={3}
                  placeholder="事件发生了什么"
                />
              </Field>
              <Field label="挂载时间点" id="event-edit-mount">
                {timepoints === null ? (
                  mountDataFailed ? (
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                      挂载数据加载失败
                      <Button size="small" onClick={() => void loadMountData()}>
                        重试
                      </Button>
                    </div>
                  ) : (
                    <div className={cn(skeletonClass, "h-9")} />
                  )
                ) : (
                  <Select
                    id="event-edit-mount"
                    className="w-full"
                    value={mountedTimepointId(detail.relations, id) ?? ""}
                    onChange={(value) => void handleMountChange(value)}
                    disabled={mountSaving}
                    options={[
                      { value: "", label: "未挂载" },
                      ...timepoints.map((tp) => ({ value: tp.id, label: tp.name })),
                    ]}
                  />
                )}
                {mountSaving && <p className="mt-1 text-xs text-muted-foreground">保存中…</p>}
                {mountError && <SaveError className="mt-1">{mountError}</SaveError>}
              </Field>
              <Field label="标签" id="event-edit-tags">
                <Input
                  id="event-edit-tags"
                  value={form.tagsInput}
                  onChange={(e) => setForm((f) => (f ? { ...f, tagsInput: e.target.value } : f))}
                  placeholder="如：主线，战争（逗号/回车分隔）"
                />
                <TagSuggest
                  suggestions={tagSuggestions}
                  visible={form.tagsInput.trim() !== ""}
                  onPick={pickTag}
                />
              </Field>
              {saveError && <SaveError>{saveError}</SaveError>}
            </div>
          </SectionCard>

          <SectionCard
            title={<>关联节点（{relationTypeLabel("occurs_in")}）</>}
            action={

              <Popover
                placement="bottomLeft"
                open={relationOpen}
                onOpenChange={(v) => {
                  if (v) {
                    setRelNodeId("");
                    setRelError(null);
                    setRelationOpen(true);
                  } else if (!relSubmitting) {
                    setRelationOpen(false);
                  }
                }}
                content={
                  <div className="flex w-72 flex-col gap-3">
                    <Field label="大纲节点" id="event-edit-node">
                      <OutlineNodeSelect
                        id="event-edit-node"
                        value={relNodeId}
                        onChange={setRelNodeId}
                        nodeOptions={nodeOptions}
                        placeholder="请选择节点"
                      />
                    </Field>
                    {relError && <SaveError>{relError}</SaveError>}
                    <div className="flex justify-end gap-2">
                      <Button onClick={() => setRelationOpen(false)} disabled={relSubmitting}>
                        取消
                      </Button>
                      <Button
                        type="primary"
                        onClick={() => void handleAddRelation()}
                        disabled={relSubmitting || relNodeId === ""}
                      >
                        {relSubmitting ? "关联中…" : "关联"}
                      </Button>
                    </div>
                  </div>
                }
              >
                <Button>+ 关联场景/章节</Button>
              </Popover>
            }
          >
            {occurring.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                暂无关联节点，新增一个
              </p>
            ) : (
              <ul className="divide-y divide-hairline-soft">
                {occurring.map((r) => (
                  <li key={r.id} className="flex items-center gap-2 py-2 text-sm">
                    <RefChip
                      to={`/outline/${r.targetId}`}
                      title="跳转大纲定位"
                      className="min-w-0 flex-1 truncate text-left"
                    >
                      {r.targetName ?? r.targetId}
                    </RefChip>
                    <Button
                      danger
                      size="small"
                      className="shrink-0"
                      onClick={() => setDeleteRelationTarget(r)}
                    >
                      取消关联
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>
        </div>
      )}

      {deleteRelationTarget && (
        <ConfirmDialog
          title="取消关联"
          description={`取消《${deleteRelationTarget.targetName ?? deleteRelationTarget.targetId}》与事件的关联？物理删除不可恢复，可重新建立。`}
          confirmLabel="取消关联"
          danger
          onConfirm={handleDeleteRelation}
          onClose={() => setDeleteRelationTarget(null)}
        />
      )}
    </section>
  );
}
