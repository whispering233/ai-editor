// 时间轴事件详情页（C4；G2.3 修订：time_label 移除 + 挂载时间点选择器）
// 路由：#/timeline/:id（2 段）；数据：GET /api/v1/entity/event/:id（EntityDetailRes：完整 data + relations）
// 「详情页（#/timeline/:id）」——字段编辑（name/description/tags，G2 无
// time_label）、**挂载时间点选择器（G2）**、occurs_in 关联管理（添加：大纲节点选择器 → POST /relation
// event → outline_node；取消：确认后 DELETE /relation/:id 物理删）、软删（H2：直接执行，级联计数 toast → 跳回列表）、
// 三态（加载骨架 / 404 / 保存失败内联）
// 参照：EntityDetail.tsx（保存交互/404 引导/软删直接执行）、HookPanel/Timeline OutlineNodeSelect（节点选择）
// 关键决策：
// - 404 错误码为 ENTITY_NOT_FOUND（事件走泛型实体路由，server/src/routes/entity.ts；的
// EVENT_NOT_FOUND 为文档示意名，ErrorCode 枚举无此码——客户端以实际码判定）
// - 已关联节点标题取关系 targetName（服务端联表填充大纲节点标题），点击跳
// #/outline/:nodeId 定位；节点选择器允许重复选择——服务端 409 RELATION_EXISTS 判重（选实现最简，
// 提示沿用 「这条关系已经存在」）
// - 关联节点选择器（UX3）：全屏模态 Dialog → Base UI Popover 轻量非模态弹层（components/ui/popover.tsx）——
// 不打断详情页编辑；409 内联提示保留在 Popover 内，选择后提交成功关闭 + 重拉详情
// - **挂载选择器（G2）**：当前挂载 = detail.relations 中 occurs_at（timepoint → event，事件为 target 端）
// 的 sourceId；变更即保存——POST /entity/event/:id/move_to { timepoint_id, order }（以 move_to 语义
// 统一，事务原子），order = 事件在当前全局序中的位置（列表 index，保位不跳位）；空 = 移出未挂载。
// 时间点/事件列表预拉（选择器选项 + 当前位置）；拉取失败 → 选择器重试（不阻塞详情主体）
// - 元信息行不展示「变更记录 N 条」入口：事件不产生 Delta，信息层级仅
// createdAt/updatedAt
// - 未保存离开守卫：**已撤销「不做」**。当初的理由（机制不存在、要手搭确认框）已不成立；
// 事件正文同样是「长表单 + 显式保存」，丢稿代价 > 接线成本。dirty 判定**直接复用保存谓词**
// （`buildEventDetailPatch(...) !== null`）——不另算一套，两端口径不可能分叉。
import { useEffect, useState } from "react";
import { Button, Input, Select } from "antd";
import { formatTimestamp, MAX_ENTITY_LIST_LIMIT, MAX_ENTITY_NAME_CHARS } from "@whispering233/ai-editor-shared";
import type { EntitySummary } from "@whispering233/ai-editor-shared";
import { PageHeader } from "@/components/ui/page-header";
import { SaveStatus } from "@/components/ui/save-status";
import { EmptyState } from "@/components/ui/empty-state";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { RefChip } from "@/components/ui/ref-chip";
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
  /** 表单值（详情 data 副本；null = 未加载） */
  const [form, setForm] = useState<EventDetailForm | null>(null);
  const [saving, setSaving] = useState(false);
  /** 最近一次保存**完成**的本地时刻（`save-status` 的 `saved` 态；进页恒 null = idle） */
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  // 关联节点选择器 Popover（UX3 轻量弹层：非模态，不打断详情页）
  const [relationOpen, setRelationOpen] = useState(false);
  const [relNodeId, setRelNodeId] = useState("");
  const [relError, setRelError] = useState<string | null>(null);
  const [relSubmitting, setRelSubmitting] = useState(false);
  // 取消关联确认（物理删）
  const [deleteRelationTarget, setDeleteRelationTarget] = useState<RelationSummaryItem | null>(
    null,
  );
  // 标签建议池（F8：独立补拉上限量聚合已存在标签；失败静默——无建议区，不影响表单）
  const [tagPool, setTagPool] = useState<string[]>([]);
  // 挂载选择器数据（G2）：时间点列表（选项）+ 事件列表（当前位置保位）；失败 → 选择器重试
  const [timepoints, setTimepoints] = useState<EntitySummary[] | null>(null);
  const [events, setEvents] = useState<EntitySummary[] | null>(null);
  const [mountDataFailed, setMountDataFailed] = useState(false);
  const [mountSaving, setMountSaving] = useState(false);
  const [mountError, setMountError] = useState<string | null>(null);

  /** 补拉全量事件聚合标签池（F8；保存新标签后随 useDataRefresh 刷新，避免建议池陈旧——oracle P2） */
  async function loadTagPool(): Promise<void> {
    try {
      const res = await listEntities("event", { limit: MAX_ENTITY_LIST_LIMIT });
      setTagPool(collectEventTags(res.items));
    } catch {
      // 失败静默（详情页独立补拉，失败仅无建议区）
    }
  }

  /**
   * 挂载选择器数据（G2）：时间点列表（选项）+ 事件列表（当前位置——move_to 保位用；
   * limit 取上限拉全量——全局事件线性序，避免超过默认页大小时 findIndex 落空）。
   * 失败 → mountDataFailed（选择器显示重试，不阻塞详情主体/表单）。
   */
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
    // 依赖仅 []：挂载拉取一次；数据变更由 useDataRefresh 兜底刷新（main.tsx key=id 保证切页 remount）
  }, []);

  const outline = useProjectStore((s) => s.outline);
  const nodeOptions = flattenTree(outline?.children ?? []);

  /** 加载详情（id 变化重载；成功重置表单为 name + data 副本） */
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
    // 依赖仅 [id]：loadDetail 每次渲染重建，但页面切换才需重载（同 EntityDetail）
  }, [id]);

  // 数据变更信号：AI 提案确认写库 / MainToolbar 刷新按钮 → 重拉详情（表单以服务端权威为准重置）+ 标签池 + 挂载数据
  useDataRefresh(() => {
    void loadDetail();
    void loadTagPool();
    void loadMountData();
  });

  // 大纲未加载时兜底拉取（节点选择器依赖；项目打开时已加载，防御直达路由场景——同 HookPanel/Timeline）
  useEffect(() => {
    if (useProjectStore.getState().outline === null && useProjectStore.getState().config !== null) {
      void useProjectStore.getState().loadOutline();
    }
  }, []);

  /** 未保存判定：**直接复用保存谓词**（`buildEventDetailPatch` 返回 null = 无变更）——
   * 不另算一套，保存说「没有变更」的时刻守卫也必然认为不脏。 */
  const dirty =
    detail !== null &&
    form !== null &&
    buildEventDetailPatch({ name: detail.name, data: detail.data }, form) !== null;

  /** 未保存守卫：**叶子自注册**（持有脏表单的组件是唯一注册者，壳不得代注册） */
  async function confirmDiscard(): Promise<boolean> {
    if (!dirty) return true;
    return useUiStore.getState().confirm({
      title: "放弃未保存的修改？",
      description: "当前事件的修改尚未保存，离开后将丢失",
    });
  }
  useUnsavedGuard(dirty, confirmDiscard);

  // 保存态四态（单源 = components/ui/save-status）：进页 idle、改字段 pending、提交中 saving、
  // 成功后 saved + 本地时刻
  const saveState = saving ? "saving" : dirty ? "pending" : savedAt !== null ? "saved" : "idle";

  /** 保存：buildEventDetailPatch 只提交变更字段（partial 浅合并，与 C3 编辑对话框同语义）；成功后重拉 */
  async function handleSave() {
    // 未就绪 / 保存中：本次不产生保存 ⇒ 返回 false，Ctrl+S 据此不存档（undefined 会被当成成功）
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
      return false; // 保存失败：Ctrl+S 据此不生成备份
    } finally {
      setSaving(false);
    }
  }

  /**
   * 挂载变更即保存（G2，以 move_to 语义统一）：
   * POST /entity/event/:id/move_to { timepoint_id（空 = 移出未挂载）, order }——
   * order = 事件在当前全局事件序中的 index（保位不跳位：改挂载不动位置）；
   * 列表未拉到/未找到（防御）→ 全局序末尾（length——不改动其他事件相对序）。
   * 成功 → toast + 重拉详情（relations 更新）；失败 → 内联错误 + 选择器回退原值
   * （受控 value = mountedId，未变更 state 即回退）。
   */
  async function handleMountChange(nextTimepointId: string) {
    if (!detail || mountSaving || !timepoints || !events) return;
    const current = mountedTimepointId(detail.relations, id);
    if (nextTimepointId === (current ?? "")) return; // 未变更（含「未挂载」选未挂载）
    const idx = events.findIndex((ev) => ev.id === id);
    const order = idx === -1 ? events.length : idx; // 未找到 → 末尾（防御，保其余事件相对序）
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

  /** 添加关联：POST /relation（event → outline_node，occurs_in）；409 判重内联提示，不关闭 Popover */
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

  /** 取消关联（物理删，确认后执行；冒泡错误给 ConfirmDialog 内联显示） */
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

  /** 软删直接执行（H2：不再弹二次确认）：DELETE → toast（级联计数）→ 跳回列表 */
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

  // Ctrl/Cmd+S 保存（B2）
  useSaveShortcut(() => handleSave(), detail !== null && form !== null);

  // ============ 渲染 ============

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
  // 标签建议（F8：按表单当前输入匹配标签池；空段不匹配 → 无建议区）
  const tagSuggestions = form === null ? [] : suggestTags(form.tagsInput, tagPool);

  /** 点选建议填入（F8）：替换最后一段 + 追加逗号；输入框焦点由 TagSuggest onMouseDown 保持 */
  function pickTag(tag: string) {
    setForm((f) => (f ? { ...f, tagsInput: applyTagSuggestion(f.tagsInput, tag) } : f));
  }

  return (
    <section>
      {/* 页头（统一壳）：标题 + 操作 + 元信息行 + 分割线 */}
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
          /* 元信息行（事件不产生 Delta，仅展示时间，信息层级） */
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

      {/* 加载骨架 */}
      {loading && !detail && (
        <div className="flex flex-col gap-4">
          <SkeletonBlock rows={5} />
          <SkeletonBlock />
        </div>
      )}

      {/* 加载失败 */}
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
          {/* 信息区：基础信息表单（name + data 两字段，G2 无 time_label——时间标签 = 挂载，详情页字段编辑 + 挂载时间点选择器） */}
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
              {/* 挂载时间点选择器（G2）：显示当前挂载 + 选择器（可清空 = 移出未挂载）；
                  变更即保存 move_to（保位）。数据预拉失败 → 行内重试（不阻塞详情主体） */}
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
                {/* 标签输入建议（F8：点选即填，替换最后一段 + 追加逗号；无匹配不显示） */}
                <TagSuggest
                  suggestions={tagSuggestions}
                  visible={form.tagsInput.trim() !== ""}
                  onPick={pickTag}
                />
              </Field>
              {saveError && <SaveError>{saveError}</SaveError>}
            </div>
          </SectionCard>

          {/* 关联区：occurs_in 关联节点管理（详情页核心交互；UX3：选择器为 Popover 轻量弹层） */}
          <SectionCard
            title={<>关联节点（{relationTypeLabel("occurs_in")}）</>}
            action={

              <Popover
                open={relationOpen}
                onOpenChange={(v) => {
                  if (v) {
                    // 打开时重置选择态（防上次残留）
                    setRelNodeId("");
                    setRelError(null);
                    setRelationOpen(true);
                  } else if (!relSubmitting) {
                    // 提交中禁止关闭（409 内联提示需要停留；Esc/点击外部同理被守卫）
                    setRelationOpen(false);
                  }
                }}
              >
                <PopoverTrigger render={<Button>+ 关联场景/章节</Button>} />
                <PopoverContent className="flex flex-col gap-3">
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
                </PopoverContent>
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

      {/* 取消关联确认（物理删不可恢复，可重新建立——同实体详情页关系删除语义） */}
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

/** 大纲节点选择器（关联场景/章节；选项来自 outline store 的树——同 HookPanel/Timeline OutlineNodeSelect） */
function OutlineNodeSelect({
  value,
  onChange,
  nodeOptions,
  placeholder = "未设置",
  id,
}: {
  value: string;
  onChange: (v: string) => void;
  nodeOptions: Array<{ id: string; label: string; depth: number }>;
  placeholder?: string;
  /** 透传给 antd `Select`，供 `<Field>` 的 `htmlFor` 落点 */
  id?: string;
}) {
  return (
    <Select
      id={id}
      className="w-full"
      value={value}
      onChange={(v) => onChange(v)}
      options={[
        { value: "", label: placeholder },
        ...nodeOptions.map((o) => ({
          value: o.id,
          label: `${`　`.repeat(o.depth)}${o.label}`,
        })),
      ]}
    />
  );
}
