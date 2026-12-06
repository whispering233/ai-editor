// 实体详情/编辑页（S3.6；替换 T7.1 占位壳；U8 起「新增关联」用共用 CreateRelationDialog；
// S5.4 起元信息行「变更记录 N 条」展开「状态预览」区块——POST /delta/compute + conflicts 标注）
// 路由：#/entities/:type/:id；数据：GET /api/v1/entity/:type/:id（含双向 relations + deltaCount）
// ——data 表单按类型差异化（lib/entity-detail.ts detailFieldsForType）、
// PUT partial 浅合并（diffData 只提交变更字段）、关系 1 跳双向展示 + 创建对话框（409 RELATION_EXISTS 提示，
// 组件抽至 components/entity/create-relation-dialog.tsx，详情模式 source 固定本实体）、
// 删关系物理删确认（轻量可重建）、软删直接执行（H2：不弹确认）+ 级联计数、404 引导
// 边界：custom_fields 仅在响应 data 已有该键时显示（MVP 无法新增键）；「问 AI」入口待 chat store
// 就绪后补（带上下文进聊天）
import { useEffect, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent, ReactNode } from "react";
import { DeleteOutlined, SaveOutlined } from "@ant-design/icons";
import { formatMonthDay, formatTimestamp, ENTITY_TYPE_LABELS, MAX_ENTITY_LIST_LIMIT } from "@whispering233/ai-editor-shared";
import type { EntityType } from "@whispering233/ai-editor-shared";
import { ConfirmDialog } from "../components/outline/dialogs";
import { CreateRelationDialog } from "../components/entity/create-relation-dialog";
import { TagsEditor } from "../components/ui/tags-editor";
import { Field } from "../components/ui/field";
import { ParentSettingSelect } from "../components/entity/parent-setting-select";
import { TypeChip } from "../components/ui/tag-chip";
import { RefChip } from "../components/ui/ref-chip";
import { ComputePreview } from "../components/delta/compute-preview";
import { entityListHost } from "../lib/entity-paths";
import { useUnsavedGuard } from "../hooks/use-unsaved-guard";
import { Button, Input, Select } from "antd";
import { PageHeader } from "@/components/ui/page-header";
import { ErrorBanner } from "@/components/ui/error-banner";
import { SaveStatus } from "@/components/ui/save-status";
import { SaveError } from "@/components/ui/save-error";
import { PanelHeader } from "@/components/ui/panel-header";
import {
  ApiError,
  CLIENT_NETWORK_ERROR,
  createRelation,
  deleteEntity,
  deleteRelation,
  getEntityDetail,
  listEntities,
  updateEntity,
  type EntityDetailRes,
  type RelationSummaryItem,
} from "../lib/api";
import {
  detailFieldsForType,
  diffData,
  fieldControlId,
  relationTypeLabel,
  settingHierarchyFromRelations,
  type DetailFieldConfig,
} from "../lib/entity-detail";
import { chapterNodeOptions } from "../lib/outline-tree";
import { useSaveShortcut } from "../lib/save-shortcut";
import { EmptyState } from "@/components/ui/empty-state";
import { SectionCard } from "@/components/ui/section-card";
import { SkeletonBlock } from "../components/ui/skeleton-block";
import { navigate } from "../hooks/use-route";
import { confirmLeave } from "../lib/leave-guard";
import { isPlainLeftClick } from "../lib/click";
import { useDataRefresh } from "../hooks/use-data-refresh";
import { useProjectStore } from "../stores/project";
import { useUiStore } from "../stores/ui";

/** 字段值 → 表单字符串（undefined/null → 空串） */
function fieldValue(form: Record<string, unknown>, key: string): string {
  const v = form[key];
  return v === undefined || v === null ? "" : String(v);
}

/** custom_fields 键值组编辑器（仅有值时显示；行内部 state，变更回调给父表单） */
function CustomFieldsEditor({
  value,
  onChange,
}: {
  value: Record<string, unknown> | undefined;
  onChange: (v: Record<string, unknown>) => void;
}) {
  const [rows, setRows] = useState<Array<{ key: string; value: string }>>(() =>
    Object.entries(value ?? {}).map(([k, v]) => ({ key: k, value: String(v ?? "") })),
  );

  // 外部值变化（重拉详情）时同步
  useEffect(() => {
    setRows(Object.entries(value ?? {}).map(([k, v]) => ({ key: k, value: String(v ?? "") })));
  }, [value]);

  function commit(next: Array<{ key: string; value: string }>) {
    setRows(next);
    const record: Record<string, unknown> = {};
    for (const r of next) {
      if (r.key.trim()) record[r.key.trim()] = r.value;
    }
    onChange(record);
  }

  return (
    <div className="flex flex-col gap-1.5">
      {rows.map((r, i) => (
        <div key={i} className="flex items-center gap-1.5">
          <div className="w-28">
            <Input
              value={r.key}
              onChange={(e) =>
                commit(rows.map((x, j) => (j === i ? { ...x, key: e.target.value } : x)))
              }
              placeholder="键"
            />
          </div>
          <Input
            value={r.value}
            onChange={(e) =>
              commit(rows.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))
            }
            placeholder="值"
            className="flex-1"
          />
          <Button onClick={() => commit(rows.filter((_, j) => j !== i))}>删除</Button>
        </div>
      ))}
      <Button className="self-start" onClick={() => commit([...rows, { key: "", value: "" }])}>
        + 添加字段
      </Button>
    </div>
  );
}

export default function EntityDetail({
  type,
  id,
  leading,
  headerActions,
  compact,
  onSaved,
  onDirtyChange,
}: {
  type: string;
  id: string;
  /** 标题行前置元素（`PageHeader` / `PanelHeader` 的 `leading`；设定工作台在左栏收起时放「设定树」展开钮） */
  leading?: ReactNode;
  /** 追加到页头操作组末尾的元素（设定工作台放右侧详情收起钮）；compact 与非 compact 两条路径都接 */
  headerActions?: ReactNode;
  /** 工作台子栏形态（仅设定页传）：页头换 `PanelHeader`（图标操作 + 单行元信息），
   * 分割线 `-mx-6` 穿透详情列内边距；不传 = 普通中栏页（`PageHeader` 文字按钮） */
  compact?: boolean;
  /** 保存成功回调（可选，附加）：人物工作台用它刷新左栏列表的姓名/角色定位——
   * 不传则行为与本卡前完全一致（其他宿主无感） */
  onSaved?: () => void;
  /** 未保存状态上报宿主（可选）：detail 与表单有差异即 dirty；宿主仅用它做自身行为
   * （如设定工作台在 dirty 时不重置表单）——**守卫由本组件自己注册**，不再交宿主 */
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const entityType = type as EntityType;

  // 挂载/切换实体时上报页面焦点（右下「问 AI」携带当前实体上下文注入右栏；路由切换时已清空）
  const setCurrentFocus = useUiStore((s) => s.setCurrentFocus);
  useEffect(() => {
    setCurrentFocus({ focus_entity_type: entityType, focus_entity_id: id });
  }, [entityType, id, setCurrentFocus]);

  const [detail, setDetail] = useState<EntityDetailRes | null>(null);
  const [loading, setLoading] = useState(false);
  const [notFound, setNotFound] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  /** 表单值（detail.data 副本；null = 未加载） */
  const [form, setForm] = useState<Record<string, unknown> | null>(null);
  const [saving, setSaving] = useState(false);
  /** 最近一次保存**完成**的本地时刻（`save-status` 的 `saved` 态；进页恒 null = idle） */
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [relationDialogOpen, setRelationDialogOpen] = useState(false);
  const [deleteRelationTarget, setDeleteRelationTarget] = useState<RelationSummaryItem | null>(
    null,
  );
  /** 「变更记录 N 条」展开状态（S5.4：下方渲染状态预览区块） */
  const [deltaOpen, setDeltaOpen] = useState(false);
  /** 设定层级修改态（I3b：修改/清除上级——先建后删，防数据丢失） */
  const [hierarchySaving, setHierarchySaving] = useState(false);
  const [hierarchyError, setHierarchyError] = useState<string | null>(null);
  /** 标签建议池（J2 + K2，setting 详情 tags 输入 datalist 候选 + 快捷选择——全量聚合既有标签；失败静默） */
  const [tagPool, setTagPool] = useState<string[]>([]);

  // 补拉全量设定标签池（setting 类型才拉；复用 Timeline 详情 loadTagPool 同款模式）
  useEffect(() => {
    if (entityType !== "setting") {
      setTagPool([]);
      return;
    }
    let cancelled = false;
    listEntities("setting", { limit: MAX_ENTITY_LIST_LIMIT })
      .then((res) => {
        if (cancelled) return;
        const tags = new Set<string>();
        for (const item of res.items) {
          if (Array.isArray(item.summary.tags)) {
            for (const t of item.summary.tags) {
              if (typeof t === "string" && t !== "") tags.add(t);
            }
          }
        }
        setTagPool(Array.from(tags).sort());
      })
      .catch(() => {
        // 失败静默（无建议不影响表单）
      });
    return () => {
      cancelled = true;
    };
  }, [entityType]);

  const fields = detailFieldsForType(entityType);

  /** 加载详情（id/type 变化重载；成功重置表单为 data 副本） */
  async function loadDetail() {
    setLoading(true);
    setLoadError(null);
    setNotFound(false);
    try {
      const res = await getEntityDetail(entityType, id);
      setDetail(res);
      setForm(JSON.parse(JSON.stringify(res.data)) as Record<string, unknown>);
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
    // 依赖仅 [entityType, id]：loadDetail 每次渲染重建，但页面切换才需重载（项目未启用 exhaustive-deps 检查）
  }, [entityType, id]);

  // 数据变更信号（问题 1）：AI 提案确认写库 / MainToolbar 刷新按钮 → 重拉详情——
  // 表单以服务端权威为准整体重置（AI 改动的字段随之同步，本地未保存编辑被覆盖属预期语义）
  useDataRefresh(() => void loadDetail());

  // 未保存状态上报宿主（设定工作台：dirty 时不重置表单）；
  // 只在值真正变化时回调（不要让每次渲染都通知宿主），卸载时清掉宿主标记（含 StrictMode 重挂）
  const dirty = detail !== null && form !== null && diffData(detail.data, form) !== null;
  const lastDirtyRef = useRef<boolean | null>(null);
  const onDirtyChangeRef = useRef(onDirtyChange);
  useEffect(() => {
    onDirtyChangeRef.current = onDirtyChange;
  }, [onDirtyChange]);
  useEffect(() => {
    if (lastDirtyRef.current === dirty) return;
    lastDirtyRef.current = dirty;
    onDirtyChangeRef.current?.(dirty);
  }, [dirty]);
  useEffect(
    () => () => {
      lastDirtyRef.current = null;
      onDirtyChangeRef.current?.(false);
    },
    [],
  );

  /** 未保存守卫：**叶子自注册**（持有脏表单的组件是唯一注册者，壳不得代注册）
   * ——本组件既服务三条独立路由，也内嵌在设定工作台里，两种宿主的离开动作都归一到 confirmLeave */
  async function confirmDiscard(): Promise<boolean> {
    if (!dirty) return true;
    return useUiStore.getState().confirm({
      title: "放弃未保存的修改？",
      description: `当前${ENTITY_TYPE_LABELS[entityType]}的修改尚未保存，离开后将丢失`,
    });
  }
  useUnsavedGuard(dirty, confirmDiscard);

  /** 层级引用 chip 的跳转：普通左键先过离开守卫，确认后才跳；修饰键 / 中键交给浏览器开新标签页。
   * 走模块级 `confirmLeave()` 而不是本组件的 `confirmDiscard`——与左栏导航 / 后退共享同一个在途确认。 */
  function openSettingWithGuard(to: string, event: ReactMouseEvent<HTMLElement>): void {
    if (!isPlainLeftClick(event)) return;
    event.preventDefault();
    void confirmLeave().then((ok) => {
      if (ok) navigate(to);
    });
  }

  // 保存态四态（单源 = components/ui/save-status）：进页 idle、改字段 pending、提交中 saving、
  // 成功后 saved + 本地时刻。不拿服务端 updated_at 冒充「刚保存过」。
  const saveState = saving ? "saving" : dirty ? "pending" : savedAt !== null ? "saved" : "idle";

  /** 保存：diffData 只提交变更字段（partial 浅合并）；成功后重拉（服务端权威） */
  async function handleSave() {
    // 未就绪 / 保存中：本次不产生保存 ⇒ 返回 false，Ctrl+S 据此不存档（undefined 会被当成成功）
    if (!detail || !form || saving) return false;
    const changed = diffData(detail.data, form);
    if (!changed) {
      useUiStore.getState().showToast("没有变更");
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      await updateEntity(entityType, id, { data: changed });
      useUiStore.getState().showToast("已保存");
      setSavedAt(new Date());
      await loadDetail();
      onSaved?.();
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

  // Ctrl/Cmd+S 保存（B2）：页面级保存注册（本页无行内编辑注册者）
  useSaveShortcut(() => handleSave(), detail !== null && form !== null);

  /** 设置字段值（tags/select 等通用入口） */
  function setField(key: string, value: unknown) {
    setForm((prev) => (prev ? { ...prev, [key]: value } : prev));
  }

  /** 软删直接执行（H2：不再弹二次确认）：DELETE → toast（级联计数）→ 跳回列表 */
  async function handleDelete() {
    if (!detail) return;
    try {
      const res = await deleteEntity(entityType, id);
      const parts: string[] = [];
      if (res.cascaded.relations > 0) parts.push(`${res.cascaded.relations} 条关联`);
      if (res.cascaded.deltas > 0) parts.push(`${res.cascaded.deltas} 条变更记录`);
      useUiStore
        .getState()
        .showToast(
          `已移入回收站，可随时还原${parts.length > 0 ? `（含 ${parts.join("、")}）` : ""}`,
        );
      navigate(entityListHost(entityType));
    } catch (err) {
      useUiStore
        .getState()
        .showToast(err instanceof ApiError ? err.message : "删除失败，请重试", "error");
    }
  }

  /** 删除关系（物理删，确认后执行） */
  async function handleDeleteRelation() {
    if (!deleteRelationTarget) return;
    try {
      await deleteRelation(deleteRelationTarget.id);
      useUiStore.getState().showToast("已删除关系");
      setDeleteRelationTarget(null);
      await loadDetail();
      onSaved?.();
    } catch (err) {
      throw err;
    }
  }

  /**
   * 修改上级（I3b）：先建新边再删旧父边——建失败则旧父保留（防数据丢失）；
   * 新父与当前相同 → 幂等跳过（不重建关系）。服务端防环/自指兜底（400 VALIDATION_ERROR 内联提示）。
   */
  async function handleSetParent(newParentId: string) {
    if (!detail || hierarchySaving) return;
    const current = settingHierarchyFromRelations(detail.relations, id).parent;
    if (newParentId === current?.parentId) return; // 幂等：未变更不重建
    setHierarchySaving(true);
    setHierarchyError(null);
    try {
      await createRelation({
        source_type: "setting",
        source_id: id,
        target_type: "setting",
        target_id: newParentId,
        relation_type: "belongs_to",
      });
      if (current) await deleteRelation(current.relationId); // 先建后删
      useUiStore.getState().showToast(current ? "已修改上级设定" : "已设置上级设定");
      await loadDetail();
      onSaved?.();
    } catch (err) {
      setHierarchyError(err instanceof ApiError ? err.message : "修改上级失败，请重试");
    } finally {
      setHierarchySaving(false);
    }
  }

  /** 清除上级：删除旧父边（物理删，可重新设置） */
  async function handleClearParent() {
    if (!detail || hierarchySaving) return;
    const current = settingHierarchyFromRelations(detail.relations, id).parent;
    if (!current) return;
    setHierarchySaving(true);
    setHierarchyError(null);
    try {
      await deleteRelation(current.relationId);
      useUiStore.getState().showToast("已清除上级设定");
      await loadDetail();
      onSaved?.();
    } catch (err) {
      setHierarchyError(err instanceof ApiError ? err.message : "清除上级失败，请重试");
    } finally {
      setHierarchySaving(false);
    }
  }

  /** 新增关联成功：重拉详情（服务端权威）+ 通知宿主刷新外列表（层级边也走这条） */
  async function handleRelationCreated() {
    await loadDetail();
    onSaved?.();
  }

  /** 关系行端点名称（本实体端用名称，另一端优先联表名称，缺省 id） */
  function relationEndpointName(r: RelationSummaryItem, side: "source" | "target"): string {
    const isSelf = (side === "source" ? r.sourceId : r.targetId) === id;
    if (isSelf) return detail?.name ?? "本实体";
    return (
      (side === "source" ? r.sourceName : r.targetName) ??
      (side === "source" ? r.sourceId : r.targetId)
    );
  }

  // ============ 渲染 ============

  if (notFound) {
    return (
      <section>
        <EmptyState
          padding="lg"
          action={
            <div className="flex justify-center gap-2">
              <Button href="#/trash">去回收站</Button>
              <Button onClick={() => navigate(entityListHost(entityType))}>返回列表</Button>
            </div>
          }
        >
          该实体不存在或已被删除
        </EmptyState>
      </section>
    );
  }

  return (
    <section>
      {compact ? (
        /* 页头（工作台子栏页头，DESIGN.md §Layout「工作台子栏页头」）：分割线 `-mx-6` 穿透列内边距；
           操作一律 24px 图标（窄列不折行），保存是唯一主操作；元信息单行不折行（MM-DD + 完整时间进 title） */
        <PanelHeader
          leading={leading}
          title={detail?.name ?? "…"}
          className="-mx-6"
          insetClassName="px-6"
          actions={
            <>
              <Button
                type="primary"
                size="small"
                icon={<SaveOutlined />}
                loading={saving}
                disabled={!detail || !dirty || saving}
                title="保存"
                aria-label="保存"
                onClick={() => void handleSave()}
              />
              <Button
                color="default"
                variant="text"
                size="small"
                icon={<DeleteOutlined />}
                disabled={!detail}
                title="移入回收站"
                aria-label="移入回收站"
                onClick={() => void handleDelete()}
              />
              {headerActions}
            </>
          }
          meta={
            detail ? (
              <div className="flex min-w-0 flex-1 items-center gap-2 text-xs text-muted-foreground">
                <span
                  className="min-w-0 truncate"
                  title={`创建于 ${formatTimestamp(detail.createdAt)} · 更新于 ${formatTimestamp(detail.updatedAt)}`}
                >
                  {`创建于 ${formatMonthDay(detail.createdAt)} · 更新于 ${formatMonthDay(detail.updatedAt)}`}
                </span>
                <RefChip
                  onClick={() => setDeltaOpen((v) => !v)}
                  title="展开状态预览：计算该实体在任意大纲节点处的累积状态"
                  tone="muted"
                  className="shrink-0"
                >
                  变更记录 {detail.deltaCount} 条
                </RefChip>
                <SaveStatus state={saveState} savedAt={savedAt} />
              </div>
            ) : undefined
          }
        />
      ) : (
        /* 普通中栏页头（统一壳）：标题 + 操作 + 元信息行 + 分割线 */
        <PageHeader
          leading={leading}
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
              {headerActions}
            </>
          }
          description={
            /* 元信息行（文字与「变更记录 N 条」入口同用 muted-foreground，双主题一致） */
            detail ? (
              <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
                <span className="min-w-0 truncate">
                  创建于 {formatTimestamp(detail.createdAt)} · 更新于{" "}
                  {formatTimestamp(detail.updatedAt)}
                </span>
                <RefChip
                  onClick={() => setDeltaOpen((v) => !v)}
                  title="展开状态预览：计算该实体在任意大纲节点处的累积状态"
                  tone="muted"
                  className="shrink-0"
                >
                  变更记录 {detail.deltaCount} 条
                </RefChip>
                <SaveStatus state={saveState} savedAt={savedAt} />
              </div>
            ) : undefined
          }
        />
      )}

      {/* 状态预览区块（S5.4：元信息行入口展开；位于表单上方） */}
      {detail && deltaOpen && (
        <ComputePreview
          type={entityType}
          id={id}
          currentData={detail.data}
          deltaCount={detail.deltaCount}
        />
      )}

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
          {/* 信息区：data 表单（按类型差异化渲染） */}
          <SectionCard title="基础信息">
            <div className="flex flex-col gap-3">
              {fields.map((f) => {
                const controlId = fieldControlId("entity-field", f);
                return (
                  <Field key={f.key} label={f.label} id={controlId}>
                    <FormField
                      field={f}
                      value={form[f.key]}
                      onChange={(v) => setField(f.key, v)}
                      tagPool={entityType === "setting" ? tagPool : undefined}
                      id={controlId ?? undefined}
                    />
                  </Field>
                );
              })}
              {/* custom_fields：响应 data 已有该键时显示（MVP 边界：无键时不可新增，见文件头注释） */}
              {"custom_fields" in detail.data && (
                <div>
                  <p className="mb-1 text-sm font-medium text-foreground">自定义字段</p>
                  <CustomFieldsEditor
                    value={form.custom_fields as Record<string, unknown> | undefined}
                    onChange={(v) => setField("custom_fields", v)}
                  />
                </div>
              )}
            </div>
            {saveError && <SaveError className="mt-3">{saveError}</SaveError>}
          </SectionCard>

          {/* 关联区：关联（1 跳双向）——setting 类型前置「层级」区块（父子边独自分区，
              下方关联列表过滤掉层级边，避免同一条边两处重复展示） */}
          <SectionCard
            title="关联"
            action={<Button onClick={() => setRelationDialogOpen(true)}>+ 新增关联</Button>}
          >
            {/* 层级区块（仅 setting）：父/子分区展示 + 设置/修改/清除上级 */}
            {entityType === "setting" &&
              (() => {
                const h = settingHierarchyFromRelations(detail.relations, id);
                return (
                  <div className="mb-4 border-b border-border/50 pb-4">
                    <div className="mb-2 flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-foreground">层级（设定父子）</h3>
                      <div className="flex items-center gap-2">
                        <ParentSettingSelect
                          value={h.parent?.parentId ?? null}
                          valueName={h.parent?.parentName}
                          excludeIds={[id]}
                          onChange={(v) => {
                            if (v) void handleSetParent(v);
                          }}
                          placeholder="设置上级"
                        />
                        {h.parent && (
                          <Button
                            danger
                            disabled={hierarchySaving}
                            onClick={() => void handleClearParent()}
                          >
                            清除
                          </Button>
                        )}
                      </div>
                    </div>
                    {hierarchyError && (
                      <p className="mb-2 text-sm text-error-text">{hierarchyError}</p>
                    )}
                    <div className="flex flex-col gap-1.5 text-sm">
                      <span className="text-muted-foreground">
                        上级：
                        {h.parent ? (
                          <RefChip
                            className="ml-1"
                            title="打开上级设定"
                            to={`/setting/${h.parent.parentId}`}
                            onClick={(e) =>
                              openSettingWithGuard(`/setting/${h.parent!.parentId}`, e)
                            }
                          >
                            {h.parent.parentName ?? h.parent.parentId}
                          </RefChip>
                        ) : (
                          <span className="ml-1 text-muted-foreground/70">
                            （独立设定——暂无上级）
                          </span>
                        )}
                      </span>
                      <span className="text-muted-foreground">
                        子设定：
                        {h.children.length === 0 ? (
                          <span className="ml-1 text-muted-foreground/70">（无）</span>
                        ) : (
                          h.children.map((c) => (
                            <RefChip
                              key={c.relationId}
                              className="ml-1"
                              title="打开子设定"
                              to={`/setting/${c.childId}`}
                              onClick={(e) => openSettingWithGuard(`/setting/${c.childId}`, e)}
                            >
                              {c.childName ?? c.childId}
                            </RefChip>
                          ))
                        )}
                      </span>
                    </div>
                  </div>
                );
              })()}

            {(() => {
              // 关联列表：setting 类型过滤掉层级边（belongs_to setting→setting）
              const list =
                entityType === "setting"
                  ? detail.relations.filter(
                      (r) =>
                        !(
                          r.relationType === "belongs_to" &&
                          r.sourceType === "setting" &&
                          r.targetType === "setting"
                        ),
                    )
                  : detail.relations;
              return list.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground/70">
                  {entityType === "setting" ? "暂无其他关联，新增一个" : "暂无关联，新增一个"}
                </p>
              ) : (
                <ul className="divide-y divide-hairline-soft">
                  {list.map((r) => {
                    const isSource = r.sourceId === id;
                    const left = relationEndpointName(r, "source");
                    const right = relationEndpointName(r, "target");
                    return (
                      <li key={r.id} className="flex items-center gap-2 py-2 text-sm">
                        <span className="max-w-28 min-w-0 truncate text-foreground">{left}</span>
                        {/* 关系类型 = 枚举，走中性 type-badge（与关联页 / 人物页关系区同实现；
                            曾用 bg-muted 内联 span ⇒ 同语义两种灰） */}
                        <TypeChip className="shrink-0">
                          {relationTypeLabel(r.relationType)} {isSource ? "→" : "←"}
                        </TypeChip>
                        <span className="min-w-0 flex-1 truncate text-foreground">{right}</span>
                        <Button
                          danger
                          size="small"
                          className="shrink-0"
                          onClick={() => setDeleteRelationTarget(r)}
                        >
                          删除
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              );
            })()}
          </SectionCard>
        </div>
      )}

      {/* 新增关联对话框（共用组件，详情模式：源固定为本实体，U8） */}
      {relationDialogOpen && (
        <CreateRelationDialog
          source={{ type: entityType, id, name: detail?.name ?? "" }}
          onCreated={handleRelationCreated}
          onClose={() => setRelationDialogOpen(false)}
        />
      )}

      {/* 删关系确认（物理删，不可恢复） */}
      {deleteRelationTarget && (
        <ConfirmDialog
          title="删除关系"
          description={`删除关系「${relationEndpointName(deleteRelationTarget, "source")} ${relationTypeLabel(deleteRelationTarget.relationType)} ${relationEndpointName(deleteRelationTarget, "target")}」？物理删除不可恢复，可重新建立。`}
          confirmLabel="删除"
          danger
          onConfirm={handleDeleteRelation}
          onClose={() => setDeleteRelationTarget(null)}
        />
      )}
    </section>
  );
}

/** 单个 data 字段控件（text/textarea/number/tags/select/toggle/outline-node） */
function FormField({
  field,
  value,
  onChange,
  tagPool,
  id,
}: {
  field: DetailFieldConfig;
  value: unknown;
  onChange: (v: unknown) => void;
  /** 规则标签建议池（J2：仅 setting.rules 使用；datalist 候选） */
  tagPool?: readonly string[];
  /** 控件 id（标签由调用点的 `Field` 关联；无 label 落点的分支忽略它） */
  id?: string;
}) {
  switch (field.control) {
    case "textarea":
      return (
        <Input.TextArea
          id={id}
          value={fieldValue({ [field.key]: value }, field.key)}
          onChange={(e) => onChange(e.target.value)}
          rows={3}
        />
      );
    case "number":
      return (
        <Input
          id={id}
          type="number"
          value={fieldValue({ [field.key]: value }, field.key)}
          onChange={(e) => onChange(e.target.value === "" ? undefined : Number(e.target.value))}
        />
      );
    // tags 分支**故意不接 id**：`TagsEditor` 是多行编辑器，单个 `htmlFor` 没有落点
    //（调用点的 `Field` 因此传 `id: null`）
    case "tags":
      return (
        <TagsEditor
          values={Array.isArray(value) ? (value as string[]) : []}
          onChange={onChange}
          placeholder="输入后回车添加下一项"
          suggestions={field.key === "tags" ? tagPool : undefined}
          quickTags={field.key === "tags" ? tagPool : undefined}
        />
      );
    case "select":
      return (
        <Select
          id={id}
          className="w-full"
          value={fieldValue({ [field.key]: value }, field.key)}
          onChange={(v) => onChange(v)}
          options={(field.options ?? []).map((opt) => ({
            value: opt,
            label: field.optionsLabels?.[opt] ?? opt,
          }))}
        />
      );
    // toggle / outline-node 是复合形态，不接 id（switch 与节点选择器共用一个 label 没有意义）
    case "toggle":
      return (
        <input
          type="checkbox"
          checked={value === true}
          onChange={(e) => onChange(e.target.checked)}
          className="h-4 w-4 accent-accent-foreground"
        />
      );
    case "outline-node":
      return (
        <OutlineNodeSelect
          value={fieldValue({ [field.key]: value }, field.key)}
          onChange={onChange}
        />
      );
    default:
      return (
        <Input
          id={id}
          value={fieldValue({ [field.key]: value }, field.key)}
          onChange={(e) => onChange(e.target.value)}
        />
      );
  }
}

/** 大纲节点选择器（hook.expected_resolve_node_id；选项来自 outline store 的树）。
 * 清空（「未设置」）→ onChange(null)：服务端 schema 为 z.string.nullable，「未设置」应存 null
 * 而非空串（健康指标按 null 判定），见 lib/entity-detail.ts diffData 的 null 透传语义 */
function OutlineNodeSelect({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string | null) => void;
}) {
  const outline = useProjectStore((s) => s.outline);
  // 只列章：预计回收节点是「伏笔在哪一章兑现」的预测，与 HookPanel 同字段选择器同口径（锚点仅章）；
  // 服务端只校验悬空引用，故这是 UI 收窄、API/tools 契约不动（卡 7.2）
  const options = chapterNodeOptions(outline);
  return (
    <Select
      className="w-full"
      value={value}
      onChange={(v) => onChange(v === "" ? null : v)}
      options={[
        { value: "", label: "未设置" },
        ...options.map((o) => ({
          value: o.id,
          label: `${`　`.repeat(o.depth)}${o.label}`,
        })),
      ]}
    />
  );
}
