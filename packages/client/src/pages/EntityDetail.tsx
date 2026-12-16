import { useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { DeleteOutlined, SaveOutlined } from "@ant-design/icons";
import { formatMonthDay, formatTimestamp, ENTITY_TYPE_LABELS, MAX_ENTITY_LIST_LIMIT, type EntityType, type EntitySummary } from "@whispering233/ai-editor-shared";
import { ConfirmDialog } from "../components/outline/dialogs";
import { CreateRelationDialog } from "../components/entity/create-relation-dialog";
import { DetailFieldInput } from "../components/entity/detail-field-input";
import { CustomFieldsEditor } from "../components/ui/custom-fields-editor";
import { Field } from "../components/ui/field";
import { FieldError } from "../components/ui/field-error";
import { TypeChip } from "../components/ui/tag-chip";
import { RefChip } from "../components/ui/ref-chip";
import { ComputePreview } from "../components/delta/compute-preview";
import { entityListHost } from "../lib/entity-paths";
import { useUnsavedGuard } from "../hooks/use-unsaved-guard";
import { Button, Select } from "antd";
import { SEARCH_DEBOUNCE_MS } from "../lib/ui-timing";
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
import { messageOf } from "../lib/error-messages";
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
  leading?: ReactNode;
  headerActions?: ReactNode;
  compact?: boolean;
  onSaved?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const entityType = type as EntityType;

  const setCurrentFocus = useUiStore((s) => s.setCurrentFocus);
  useEffect(() => {
    setCurrentFocus({ focus_entity_type: entityType, focus_entity_id: id });
  }, [entityType, id, setCurrentFocus]);

  const [detail, setDetail] = useState<EntityDetailRes | null>(null);
  const [loading, setLoading] = useState(false);
  const [notFound, setNotFound] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [form, setForm] = useState<Record<string, unknown> | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [relationDialogOpen, setRelationDialogOpen] = useState(false);
  const [deleteRelationTarget, setDeleteRelationTarget] = useState<RelationSummaryItem | null>(
    null,
  );
  const [deltaOpen, setDeltaOpen] = useState(false);
  const [hierarchySaving, setHierarchySaving] = useState(false);
  const [hierarchyError, setHierarchyError] = useState<string | null>(null);
  const [parentOpen, setParentOpen] = useState(false);
  const [parentCandidates, setParentCandidates] = useState<EntitySummary[] | null>(null);
  const [parentQ, setParentQ] = useState("");
  const [parentLoading, setParentLoading] = useState(false);
  const [parentFailed, setParentFailed] = useState(false);
  const parentLoadSeq = useRef(0);
  const [tagPool, setTagPool] = useState<string[]>([]);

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
      });
    return () => {
      cancelled = true;
    };
  }, [entityType]);

  const fields = detailFieldsForType(entityType);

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
  }, [entityType, id]);

  useDataRefresh(() => void loadDetail());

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

  async function confirmDiscard(): Promise<boolean> {
    if (!dirty) return true;
    return useUiStore.getState().confirm({
      title: "放弃未保存的修改？",
      description: `当前${ENTITY_TYPE_LABELS[entityType]}的修改尚未保存，离开后将丢失`,
    });
  }
  useUnsavedGuard(dirty, confirmDiscard);

  function openSettingWithGuard(to: string, event: ReactMouseEvent<HTMLElement>): void {
    if (!isPlainLeftClick(event)) return;
    event.preventDefault();
    void confirmLeave().then((ok) => {
      if (ok) navigate(to);
    });
  }

  const saveState = saving ? "saving" : dirty ? "pending" : savedAt !== null ? "saved" : "idle";

  async function handleSave() {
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
      return false;
    } finally {
      setSaving(false);
    }
  }

  useSaveShortcut(() => handleSave(), detail !== null && form !== null);

  function setField(key: string, value: unknown) {
    setForm((prev) => (prev ? { ...prev, [key]: value } : prev));
  }

  async function handleDelete() {
    if (!detail) return;
    try {
      const res = await deleteEntity(entityType, id);
      const parts: string[] = [];
      if (res.cascaded.relations > 0) parts.push(`${res.cascaded.relations} 条关联`);
      if (res.cascaded.deltas > 0) parts.push(`${res.cascaded.deltas} 条变更记录`);
      useUiStore.getState().showToast(`已移入回收站，可随时还原${parts.length > 0 ? `（含 ${parts.join("、")}）` : ""}`);
      navigate(entityListHost(entityType));
    } catch (err) {
      useUiStore.getState().showToast(messageOf(err, "删除失败，请重试"), "error");
    }
  }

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

  async function loadParentCandidates() {
    const seq = ++parentLoadSeq.current;
    setParentLoading(true);
    setParentFailed(false);
    try {
      const res = await listEntities("setting", {
        q: parentQ.trim() || undefined,
        limit: 100,
        sort: "name",
      });
      if (seq !== parentLoadSeq.current) return;
      setParentCandidates(res.items.filter((c) => c.id !== id));
    } catch {
      if (seq !== parentLoadSeq.current) return;
      setParentCandidates(null);
      setParentFailed(true);
    } finally {
      if (seq === parentLoadSeq.current) setParentLoading(false);
    }
  }

  useEffect(() => {
    if (!parentOpen) return;
    const timer = setTimeout(
      () => void loadParentCandidates(),
      parentQ.trim() ? SEARCH_DEBOUNCE_MS : 0,
    );
    return () => clearTimeout(timer);
  }, [parentQ, parentOpen]);

  async function handleSetParent(newParentId: string) {
    if (!detail || hierarchySaving) return;
    const current = settingHierarchyFromRelations(detail.relations, id).parent;
    if (newParentId === current?.parentId) return;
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
      if (current) await deleteRelation(current.relationId);
      useUiStore.getState().showToast(current ? "已修改上级设定" : "已设置上级设定");
      await loadDetail();
      onSaved?.();
    } catch (err) {
      setHierarchyError(err instanceof ApiError ? err.message : "修改上级失败，请重试");
    } finally {
      setHierarchySaving(false);
    }
  }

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

  async function handleRelationCreated() {
    await loadDetail();
    onSaved?.();
  }

  function relationEndpointName(r: RelationSummaryItem, side: "source" | "target"): string {
    const isSelf = (side === "source" ? r.sourceId : r.targetId) === id;
    if (isSelf) return detail?.name ?? "本实体";
    return (
      (side === "source" ? r.sourceName : r.targetName) ??
      (side === "source" ? r.sourceId : r.targetId)
    );
  }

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

      {detail && deltaOpen && (
        <ComputePreview
          type={entityType}
          id={id}
          currentData={detail.data}
          deltaCount={detail.deltaCount}
        />
      )}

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

          <SectionCard
            title="关联"
            action={<Button onClick={() => setRelationDialogOpen(true)}>+ 新增关联</Button>}
          >
            {entityType === "setting" &&
              (() => {
                const h = settingHierarchyFromRelations(detail.relations, id);
                const parentDisplayName = h.parent
                  ? (h.parent.parentName ??
                    parentCandidates?.find((c) => c.id === h.parent!.parentId)?.name ??
                    h.parent.parentId)
                  : "";
                return (
                  <div className="mb-4 border-b border-border/50 pb-4">
                    <div className="mb-2 flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-foreground">层级（设定父子）</h3>
                      <div className="flex items-center gap-2">
                        <Select
                          className="min-w-32"
                          aria-label="上级设定"
                          title={h.parent ? `上级设定：${parentDisplayName}` : "设置上级"}
                          value={h.parent?.parentId}
                          placeholder="设置上级"
                          labelRender={() => `上级：${parentDisplayName}`}
                          disabled={hierarchySaving}
                          open={parentOpen}
                          onOpenChange={(next) => {
                            setParentOpen(next);
                            if (next) setParentQ("");
                          }}
                          showSearch={{
                            filterOption: false,
                            searchValue: parentQ,
                            onSearch: setParentQ,
                          }}
                          loading={parentLoading}
                          popupMatchSelectWidth={false}
                          options={(parentCandidates ?? []).map((c) => {
                            const category =
                              typeof c.summary?.category === "string" ? c.summary.category : "";
                            return {
                              value: c.id,
                              label: (
                                <span className="flex min-w-0 items-baseline gap-2">
                                  <span className="min-w-0 truncate">{c.name}</span>
                                  {category && (
                                    <span className="shrink-0 text-xs text-muted-foreground">
                                      {category}
                                    </span>
                                  )}
                                </span>
                              ),
                            };
                          })}
                          notFoundContent={
                            parentFailed ? (
                              <div className="flex items-center justify-between gap-2 px-2 py-3">
                                <FieldError as="span">列表加载失败</FieldError>
                                <Button
                                  size="small"
                                  onMouseDown={(e) => e.preventDefault()}
                                  onClick={() => void loadParentCandidates()}
                                >
                                  重试
                                </Button>
                              </div>
                            ) : parentCandidates === null ? (
                              <p className="px-2 py-3 text-center text-xs text-muted-foreground">
                                加载中…
                              </p>
                            ) : (
                              <p className="px-2 py-3 text-center text-xs text-muted-foreground">
                                {parentQ ? "没有匹配的设定" : "还没有其他设定"}
                              </p>
                            )
                          }
                          onChange={(value) => {
                            setParentOpen(false);
                            if (value) void handleSetParent(value);
                          }}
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

      {relationDialogOpen && (
        <CreateRelationDialog
          source={{ type: entityType, id, name: detail?.name ?? "" }}
          onCreated={handleRelationCreated}
          onClose={() => setRelationDialogOpen(false)}
        />
      )}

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
  tagPool?: readonly string[];
  id?: string;
}) {
  const outline = useProjectStore((s) => s.outline);
  const outlineNodeOptions = useMemo(() => chapterNodeOptions(outline), [outline]);

  return (
    <DetailFieldInput
      field={field}
      value={value}
      onChange={onChange}
      id={id}
      tagPool={tagPool}
      nodeOptions={outlineNodeOptions}
      outlineEmptyAsNull
    />
  );
}
