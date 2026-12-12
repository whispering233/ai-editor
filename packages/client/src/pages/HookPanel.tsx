import { useEffect, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { formatTimestamp, HOOK_CATEGORIES, MAX_ENTITY_NAME_CHARS } from "@whispering233/ai-editor-shared";
import type { EntitySummary } from "@whispering233/ai-editor-shared";
import {
  ArrowUpOutlined,
  CheckCircleFilled,
  CheckOutlined,
  CloseOutlined,
  DeleteOutlined,
  EditOutlined,
  EyeOutlined,
  MinusCircleFilled,
} from "@ant-design/icons";
import { RowContextMenu } from "../components/entity/row-context-menu";
import { OutlineNodeSelect } from "../components/entity/outline-node-select";
import { Button, Input, Select } from "antd";
import { TypeChip } from "@/components/ui/tag-chip";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { skeletonClass } from "@/lib/styles";
import { ErrorBanner } from "@/components/ui/error-banner";
import { Field } from "@/components/ui/field";
import { RefChip } from "@/components/ui/ref-chip";
import { SuggestionDatalist } from "@/components/ui/suggestion-datalist";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  ApiError,
  CLIENT_NETWORK_ERROR,
  createEntity,
  createRelation,
  deleteEntity,
  getEntityDetail,
  getWrittenUnresolvedHooks,
  listEntities,
  listRelations,
  updateEntity,
  type EntityDetailRes,
  type RelationSummaryItem,
  type WrittenUnresolvedHookItem,
} from "../lib/api";
import { detailFieldsForType, diffData, fieldControlId, type DetailFieldConfig } from "../lib/entity-detail";
import { HOOK_STATUS_LABEL, HOOK_TIMING_LABEL } from "../lib/entity-list";
import {
  anchorNodeForAbandon,
  buildPlantRelationBody,
  dependentsCount,
  dependencyNames,
  expandDependencyChain,
  filterWrittenUnresolved,
  groupHooksByStatus,
  hookPanelWrittenState,
  involvesNames,
  relationsOfType,
  runAbandonWrite,
  runLifecycleWrite,
  WRITTEN_UNRESOLVED_LABEL,
  writtenUnresolvedByHookId,
  type DepChainNode,
  type HookGroups,
  type HookLifecycleKind,
} from "../lib/hook-panel";
import { LIFECYCLE_STATUS } from "../lib/hook-panel";
import { chapterNodeExists, chapterNodeOptions } from "../lib/outline-tree";
import { cn } from "../lib/utils";

import { useDataRefresh } from "../hooks/use-data-refresh";
import { useSaveShortcut } from "../lib/save-shortcut";
import { useProjectStore } from "../stores/project";
import { useUiStore } from "../stores/ui";
import { SaveError } from "@/components/ui/save-error";

const LIFECYCLE_LABEL: Record<HookLifecycleKind, string> = {
  advance: "推进",
  resolve: "回收",
  abandon: "废弃",
};

function isTerminal(status: unknown): boolean {
  return status === "resolved" || status === "abandoned";
}

function fieldValue(form: Record<string, unknown>, key: string): string {
  const v = form[key];
  return v === undefined || v === null ? "" : String(v);
}

interface ChainState {
  status: "loading" | "ready" | "error";
  nodes: DepChainNode[];
}

export default function HookPanel() {
  const [items, setItems] = useState<EntitySummary[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  useDataRefresh(() => setReloadTick((t) => t + 1));
  const [depEdges, setDepEdges] = useState<RelationSummaryItem[]>([]);
  const [depEdgesFailed, setDepEdgesFailed] = useState(false);
  const [writtenUnresolved, setWrittenUnresolved] = useState<WrittenUnresolvedHookItem[]>([]);
  const [writtenUnresolvedFailed, setWrittenUnresolvedFailed] = useState(false);
  const [writtenRetryTick, setWrittenRetryTick] = useState(0);
  const [onlyWrittenUnresolved, setOnlyWrittenUnresolved] = useState(false);

  const [detailTarget, setDetailTarget] = useState<EntityDetailRes | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const [lifecycleTarget, setLifecycleTarget] = useState<EntityDetailRes | null>(null);
  const [lifecycleKind, setLifecycleKind] = useState<HookLifecycleKind>("advance");
  const [lifecycleNodeId, setLifecycleNodeId] = useState("");
  const [lifecycleDesc, setLifecycleDesc] = useState("");
  const [lifecycleError, setLifecycleError] = useState<string | null>(null);
  const [lifecycleSubmitting, setLifecycleSubmitting] = useState(false);

  const [editTarget, setEditTarget] = useState<EntityDetailRes | null>(null);
  const [editForm, setEditForm] = useState<Record<string, unknown> | null>(null);
  const editDirty =
    editTarget !== null && editForm !== null && diffData(editTarget.data, editForm) !== null;
  const [editError, setEditError] = useState<string | null>(null);
  const [editSaving, setEditSaving] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [createName, setCreateName] = useState("");
  const [createData, setCreateData] = useState<Record<string, unknown>>({});
  const [createPlantNodeId, setCreatePlantNodeId] = useState("");
  const [createError, setCreateError] = useState<string | null>(null);
  const [createSubmitting, setCreateSubmitting] = useState(false);

  const [chains, setChains] = useState<Record<string, ChainState>>({});

  const config = useProjectStore((s) => s.config);
  const outline = useProjectStore((s) => s.outline);
  const nodeOptions = chapterNodeOptions(outline);
  const writtenUnresolvedById = writtenUnresolvedByHookId(writtenUnresolved);
  const visibleItems =
    items === null
      ? null
      : filterWrittenUnresolved(items, writtenUnresolvedById, onlyWrittenUnresolved);
  const groups: HookGroups | null = visibleItems === null ? null : groupHooksByStatus(visibleItems);
  const writtenState = hookPanelWrittenState({
    failed: writtenUnresolvedFailed,
    enabled: onlyWrittenUnresolved,
    count: visibleItems?.length ?? 0,
  });

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setDepEdgesFailed(false);
    setChains({});
    void listEntities("hook", {})
      .then((res) => {
        if (!cancelled) setItems(res.items);
      })
      .catch((err) => {
        if (!cancelled) {
          setItems(null);
          setError(err instanceof ApiError ? err.code : CLIENT_NETWORK_ERROR);
        }
      });
    void listRelations({ source_type: "hook", relation_type: "depends_on", depth: 1 })
      .then((res) => {
        if (!cancelled) setDepEdges(res.relations);
      })
      .catch(() => {
        if (!cancelled) setDepEdgesFailed(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [reloadTick]);

  useEffect(() => {
    let cancelled = false;
    void getWrittenUnresolvedHooks()
      .then((res) => {
        if (cancelled) return;
        setWrittenUnresolved(res.items);
        setWrittenUnresolvedFailed(false);
      })
      .catch(() => {
        if (!cancelled) setWrittenUnresolvedFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [reloadTick, writtenRetryTick]);

  useEffect(() => {
    if (useProjectStore.getState().outline === null && useProjectStore.getState().config !== null) {
      void useProjectStore.getState().loadOutline();
    }
  }, []);

  async function openDetail(hook: EntitySummary) {
    setDetailTarget(null);
    setDetailLoading(true);
    setDetailError(null);
    try {
      setDetailTarget(await getEntityDetail("hook", hook.id));
    } catch (err) {
      setDetailError(err instanceof ApiError ? err.message : "详情加载失败，请重试");
    } finally {
      setDetailLoading(false);
    }
  }

  async function openLifecycle(kind: HookLifecycleKind, hook: EntitySummary) {
    setLifecycleTarget(null);
    setLifecycleError(null);
    setLifecycleDesc("");
    try {
      const detail = await getEntityDetail("hook", hook.id);
      const cp = useProjectStore.getState().config?.currentPosition;
      const defaultNode =
        cp !== null && cp !== undefined && cp !== "" && chapterNodeExists(outline, cp) ? cp : "";
      setLifecycleNodeId(defaultNode);
      setLifecycleKind(kind);
      setLifecycleTarget(detail);
    } catch {
      useUiStore.getState().showToast("无法读取伏笔状态，请重试", "error");
    }
  }

  async function handleLifecycleConfirm() {
    const detail = lifecycleTarget;
    if (!detail || lifecycleSubmitting) return;
    const kind = lifecycleKind;
    setLifecycleSubmitting(true);
    setLifecycleError(null);
    try {
      if (kind === "abandon") {
        const anchor = anchorNodeForAbandon(config, outline);
        if (anchor === null) {
          setLifecycleError("大纲无章节，无法记录废弃变更");
          return;
        }
        await runAbandonWrite({
          hookId: detail.id,
          nodeId: anchor,
          description: lifecycleDesc.trim(),
        });
      } else {
        if (lifecycleNodeId === "") {
          setLifecycleError("请选择章节点");
          return;
        }
        await runLifecycleWrite({
          kind,
          hookId: detail.id,
          nodeId: lifecycleNodeId,
          description: lifecycleDesc.trim(),
        });
      }
      useUiStore.getState().showToast(`已${LIFECYCLE_LABEL[kind]}`);
      setLifecycleTarget(null);
      setReloadTick((t) => t + 1);
    } catch (err) {
      setLifecycleError(err instanceof ApiError ? err.message : "操作失败，请重试");
    } finally {
      setLifecycleSubmitting(false);
    }
  }

  async function openEdit(hook: EntitySummary) {
    setEditTarget(null);
    setEditError(null);
    try {
      const detail = await getEntityDetail("hook", hook.id);
      setEditTarget(detail);
      setEditForm(JSON.parse(JSON.stringify(detail.data)) as Record<string, unknown>);
    } catch {
      useUiStore.getState().showToast("无法读取伏笔数据，请重试", "error");
    }
  }

  async function handleEditSave() {
    if (!editTarget || !editForm || editSaving) return false;
    const changed = diffData(editTarget.data, editForm);
    if (!changed) {
      useUiStore.getState().showToast("没有变更");
      setEditTarget(null);
      return;
    }
    setEditSaving(true);
    setEditError(null);
    try {
      await updateEntity("hook", editTarget.id, { data: changed });
      useUiStore.getState().showToast("已保存");
      setEditTarget(null);
      setReloadTick((t) => t + 1);
    } catch (err) {
      setEditError(err instanceof ApiError ? err.message : "保存失败，请重试");
      return false;
    } finally {
      setEditSaving(false);
    }
  }

  async function requestCloseEdit(): Promise<void> {
    if (editSaving) return;
    if (editDirty) {
      const ok = await useUiStore.getState().confirm({
        title: "放弃未保存的修改？",
        description: "伏笔编辑内容尚未保存，关闭后会丢失。",
        danger: true,
      });
      if (!ok) return;
    }
    setEditTarget(null);
  }

  useSaveShortcut(() => handleEditSave(), editTarget !== null);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    const name = createName.trim();
    if (!name) {
      setCreateError("请输入名称");
      return;
    }
    setCreateSubmitting(true);
    setCreateError(null);
    try {
      const res = await createEntity("hook", { name, data: createData });
      if (createPlantNodeId !== "") {
        try {
          await createRelation(buildPlantRelationBody(res.id, createPlantNodeId));
        } catch (plantErr) {
          useUiStore
            .getState()
            .showToast(
              `已创建伏笔《${name}》，但埋点关联失败：${plantErr instanceof ApiError ? plantErr.message : "未知错误"}`,
              "error",
            );
          setCreateOpen(false);
          setReloadTick((t) => t + 1);
          return;
        }
      }
      useUiStore.getState().showToast(`已创建伏笔《${name}》`);
      setCreateOpen(false);
      setCreateName("");
      setCreateData({});
      setCreatePlantNodeId("");
      setReloadTick((t) => t + 1);
    } catch (err) {
      setCreateError(err instanceof ApiError ? err.message : "创建失败，请重试");
    } finally {
      setCreateSubmitting(false);
    }
  }

  async function handleDelete(hook: EntitySummary) {
    try {
      const res = await deleteEntity("hook", hook.id);
      const parts: string[] = [];
      if (res.cascaded.relations > 0) parts.push(`${res.cascaded.relations} 条关联`);
      if (res.cascaded.deltas > 0) parts.push(`${res.cascaded.deltas} 条变更记录`);
      useUiStore
        .getState()
        .showToast(
          `已移入回收站，可随时还原${parts.length > 0 ? `（含 ${parts.join("、")}）` : ""}`,
        );
      setReloadTick((t) => t + 1);
    } catch (err) {
      useUiStore
        .getState()
        .showToast(err instanceof ApiError ? err.message : "删除失败，请重试", "error");
    }
  }

  async function toggleChain(hook: EntitySummary) {
    if (chains[hook.id]) {
      setChains((c) => {
        const next = { ...c };
        delete next[hook.id];
        return next;
      });
      return;
    }
    setChains((c) => ({ ...c, [hook.id]: { status: "loading", nodes: [] } }));
    try {
      const depsOf = new Map<string, RelationSummaryItem[]>();
      const names = new Map<string, string>();
      const queue: Array<{ id: string; depth: number }> = [{ id: hook.id, depth: 0 }];
      const visited = new Set<string>();
      while (queue.length > 0) {
        const { id, depth } = queue.shift()!;
        if (visited.has(id)) continue;
        visited.add(id);
        const detail = await getEntityDetail("hook", id);
        names.set(id, detail.name);
        const deps = relationsOfType(detail.relations, "depends_on").filter(
          (r) => r.sourceId === id,
        );
        depsOf.set(id, deps);
        if (depth >= 2) continue;
        for (const d of deps) {
          if (!names.has(d.targetId)) names.set(d.targetId, d.targetName ?? d.targetId);
          queue.push({ id: d.targetId, depth: depth + 1 });
        }
      }
      const nodes = expandDependencyChain({ startHookId: hook.id, depsOf, names });
      setChains((c) => ({ ...c, [hook.id]: { status: "ready", nodes } }));
    } catch {
      setChains((c) => ({ ...c, [hook.id]: { status: "error", nodes: [] } }));
    }
  }

  return (
    <section>
      <PageHeader
        title="伏笔池"
        controls={
          <>
            <button
              type="button"
              onClick={() => setOnlyWrittenUnresolved((cur) => !cur)}
              aria-pressed={onlyWrittenUnresolved}
              className={cn(
                "rounded-full border px-2.5 py-0.5 text-xs transition-colors",
                onlyWrittenUnresolved
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-muted text-muted-foreground hover:text-foreground",
              )}
            >
              只看{WRITTEN_UNRESOLVED_LABEL}
            </button>
            <Button type="primary" className="ml-auto" onClick={() => setCreateOpen(true)}>
              + 新建伏笔
            </Button>
          </>
        }
      />

      {error !== null && (
        <ErrorBanner
          className="mb-3"
          message={
            error === CLIENT_NETWORK_ERROR
              ? "无法连接服务，请确认 ai-editor 服务已启动。"
              : "伏笔池加载失败，请重试。"
          }
          onRetry={() => setReloadTick((t) => t + 1)}
        />
      )}

      {loading && groups === null && error === null && (
        <div className="space-y-4">
          {Array.from({ length: 3 }, (_, gi) => (
            <div key={gi} className="rounded-md border border-border">
              <div className={cn(skeletonClass, "h-4 w-20 px-3 py-1.5")} />
              {Array.from({ length: gi === 0 ? 3 : 1 }, (_, ri) => (
                <div
                  key={ri}
                  className="flex items-center gap-3 border-t border-border/70 px-3 py-2.5"
                >
                  <div className={cn(skeletonClass, "h-4 w-1/3")} />
                  <div className={cn(skeletonClass, "h-3 w-16")} />
                  <div className={cn(skeletonClass, "ml-auto h-6 w-6")} />
                </div>
              ))}
            </div>
          ))}
        </div>
      )}

      {!loading && groups !== null && items?.length === 0 && (
        <EmptyState
          action={
            <Button type="primary" onClick={() => setCreateOpen(true)}>
              + 新建伏笔
            </Button>
          }
        >
          还没有伏笔。好伏笔要趁早埋下——先新建一个，或在聊天里让 AI 帮你规划。
        </EmptyState>
      )}

      {writtenState === "error" && (
        <ErrorBanner
          className="mb-3"
          layout="row"
          message="已写未回收检测失败"
          onRetry={() => setWrittenRetryTick((t) => t + 1)}
        />
      )}

      {writtenState === "empty" && items !== null && items.length > 0 && (
        <div className="mb-3 flex items-center gap-2 text-sm text-muted-foreground">
          <span>没有命中「{WRITTEN_UNRESOLVED_LABEL}」的伏笔。</span>
          <Button size="small" onClick={() => setOnlyWrittenUnresolved(false)}>
            清空筛选
          </Button>
        </div>
      )}

      {groups !== null && items && items.length > 0 && (
        <div className="space-y-4">
          <HookGroupSection
            title="活跃"
            icon={<span className="size-2 shrink-0 rounded-full bg-primary" />}
            hooks={groups.active}
            writtenUnresolvedById={writtenUnresolvedById}
            depEdges={depEdges}
            depEdgesFailed={depEdgesFailed}
            chains={chains}
            onToggleChain={toggleChain}
            onDetail={openDetail}
            onLifecycle={openLifecycle}
            onEdit={openEdit}
            onDelete={(hook) => void handleDelete(hook)}
            onRelationCreated={() => setReloadTick((t) => t + 1)}
          />
          <HookGroupSection
            title="已回收"
            icon={<CheckCircleFilled className="shrink-0 text-sm text-primary" />}
            hooks={groups.resolved}
            writtenUnresolvedById={writtenUnresolvedById}
            depEdges={depEdges}
            depEdgesFailed={depEdgesFailed}
            chains={chains}
            onToggleChain={toggleChain}
            onDetail={openDetail}
            onLifecycle={openLifecycle}
            onEdit={openEdit}
            onDelete={(hook) => void handleDelete(hook)}
            onRelationCreated={() => setReloadTick((t) => t + 1)}
          />
          <HookGroupSection
            title="已废弃"
            icon={<MinusCircleFilled className="shrink-0 text-sm text-muted-foreground" />}
            hooks={groups.abandoned}
            writtenUnresolvedById={writtenUnresolvedById}
            depEdges={depEdges}
            depEdgesFailed={depEdgesFailed}
            chains={chains}
            onToggleChain={toggleChain}
            onDetail={openDetail}
            onLifecycle={openLifecycle}
            onEdit={openEdit}
            onDelete={(hook) => void handleDelete(hook)}
            onRelationCreated={() => setReloadTick((t) => t + 1)}
          />
        </div>
      )}

      <Dialog open={createOpen} onOpenChange={(v) => !v && setCreateOpen(false)}>
        <DialogContent width="md">
          <DialogHeader>
            <DialogTitle>新建伏笔</DialogTitle>
          </DialogHeader>
          <form id="create-hook-form" onSubmit={handleCreate} className="flex flex-col gap-3">
            <Field label="名称（必填）" id="hook-create-name">
              <Input
                id="hook-create-name"
                value={createName}
                onChange={(e) => setCreateName(e.target.value)}
                placeholder="如：身世之谜"
                maxLength={MAX_ENTITY_NAME_CHARS}
              />
            </Field>
            <HookDataFields
              fields={CREATE_DATA_FIELDS}
              data={createData}
              onChange={setCreateData}
              nodeOptions={nodeOptions}
            />
            <Field label="埋点章节点（选填，可空）" id="hook-create-plant-node">
              <OutlineNodeSelect
                id="hook-create-plant-node"
                value={createPlantNodeId}
                onChange={setCreatePlantNodeId}
                nodeOptions={nodeOptions}
              />
            </Field>
            {createError && <SaveError>{createError}</SaveError>}
          </form>
          <DialogFooter>
            <Button onClick={() => setCreateOpen(false)} disabled={createSubmitting}>
              取消
            </Button>
            <Button
              type="primary"
              htmlType="submit"
              form="create-hook-form"
              disabled={createSubmitting}
            >
              创建
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={detailTarget !== null || detailLoading}
        onOpenChange={(v) => !v && setDetailTarget(null)}
      >
        <DialogContent width="lg">
          <DialogHeader>
            <DialogTitle>伏笔详情</DialogTitle>
          </DialogHeader>
          {detailLoading && <p className="py-4 text-sm text-muted-foreground">加载中…</p>}
          {detailError && <p className="py-4 text-sm text-error-text">{detailError}</p>}
          {detailTarget && <HookDetailView detail={detailTarget} />}
          <DialogFooter>
            <Button onClick={() => setDetailTarget(null)}>关闭</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {lifecycleTarget && (
        <Dialog open onOpenChange={(v) => !v && !lifecycleSubmitting && setLifecycleTarget(null)}>
          <DialogContent width="md">
            <DialogHeader>
              <DialogTitle>
                {LIFECYCLE_LABEL[lifecycleKind]}伏笔《{lifecycleTarget.name}》
              </DialogTitle>
            </DialogHeader>
            <div className="flex flex-col gap-3">
              {lifecycleKind !== "abandon" && (
                <Field label="章节点（默认阅读进度）" id="hook-lifecycle-node">
                  <OutlineNodeSelect
                    id="hook-lifecycle-node"
                    value={lifecycleNodeId}
                    onChange={setLifecycleNodeId}
                    nodeOptions={nodeOptions}
                    placeholder="请选择章节点"
                  />
                </Field>
              )}
              <Field label="描述" id="hook-lifecycle-desc">
                <Input.TextArea
                  id="hook-lifecycle-desc"
                  value={lifecycleDesc}
                  onChange={(e) => setLifecycleDesc(e.target.value)}
                  rows={2}
                  placeholder={
                    lifecycleKind === "abandon" ? "说明废弃原因" : "说明伏笔如何被推进/回收"
                  }
                />
              </Field>
              <div className="rounded-md border border-primary/25 bg-primary/5 px-3 py-2 text-sm">
                <p className="font-medium text-foreground">将写入：</p>
                <p className="mt-1 text-muted-foreground">
                  status → {LIFECYCLE_STATUS[lifecycleKind]}
                  {lifecycleKind === "advance" && " + 推进关系"}
                  {lifecycleKind === "resolve" && " + 回收关系"}
                  {" + 同步 status"}
                </p>
                {lifecycleKind === "resolve" && depEdgesFailed && (
                  <SaveError className="mt-2">依赖关系加载失败，无法确认依赖者</SaveError>
                )}
                {lifecycleKind === "resolve" &&
                  !depEdgesFailed &&
                  dependentsCount(depEdges, lifecycleTarget.id) > 0 && (
                    <SaveError className="mt-2">
                      有 {dependentsCount(depEdges, lifecycleTarget.id)} 个伏笔依赖此伏笔
                    </SaveError>
                  )}
              </div>
              {lifecycleError && <SaveError>{lifecycleError}</SaveError>}
            </div>
            <DialogFooter>
              <Button onClick={() => setLifecycleTarget(null)} disabled={lifecycleSubmitting}>
                取消
              </Button>
              <Button
                type="primary"
                onClick={() => void handleLifecycleConfirm()}
                disabled={lifecycleSubmitting}
              >
                {lifecycleSubmitting ? "提交中…" : `确认${LIFECYCLE_LABEL[lifecycleKind]}`}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {editTarget && editForm && (
        <Dialog
          open
          onOpenChange={(v) => {
            if (!v) void requestCloseEdit();
          }}
        >
          <DialogContent width="md">
            <DialogHeader>
              <DialogTitle>编辑伏笔《{editTarget.name}》</DialogTitle>
            </DialogHeader>
            <div className="flex flex-col gap-3">
              <HookDataFields
                fields={detailFieldsForType("hook")}
                data={editForm}
                onChange={(next) => setEditForm((prev) => (prev ? { ...prev, ...next } : prev))}
                nodeOptions={nodeOptions}
              />
              {editError && <SaveError>{editError}</SaveError>}
            </div>
            <DialogFooter>
              <Button onClick={() => void requestCloseEdit()} disabled={editSaving}>
                取消
              </Button>
              <Button
                type="primary"
                onClick={() => void handleEditSave()}
                disabled={editSaving || !editDirty}
              >
                {editSaving ? "保存中…" : "保存"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </section>
  );
}

export function HookGroupSection({
  title,
  icon,
  hooks,
  writtenUnresolvedById,
  depEdges,
  depEdgesFailed,
  chains,
  onToggleChain,
  onDetail,
  onLifecycle,
  onEdit,
  onDelete,
  onRelationCreated,
}: {
  title: string;
  icon: ReactNode;
  hooks: EntitySummary[];
  writtenUnresolvedById: Map<string, WrittenUnresolvedHookItem>;
  depEdges: RelationSummaryItem[];
  depEdgesFailed: boolean;
  chains: Record<string, ChainState>;
  onToggleChain: (hook: EntitySummary) => void;
  onDetail: (hook: EntitySummary) => void;
  onLifecycle: (kind: HookLifecycleKind, hook: EntitySummary) => void;
  onEdit: (hook: EntitySummary) => void;
  onDelete: (hook: EntitySummary) => void;
  onRelationCreated: () => void;
}) {
  return (
    <div className="overflow-hidden rounded-md border border-border">
      <div className="flex items-center gap-1.5 border-b border-border bg-muted/30 px-3 py-1.5 text-sm font-medium text-foreground">
        {icon}
        <span>{title}</span>
        <span className="text-muted-foreground">({hooks.length})</span>
      </div>
      {hooks.length === 0 ? (
        <p className="px-3 py-2 text-xs text-muted-foreground/70">（空）</p>
      ) : (
        <ul className="divide-y divide-hairline-soft">
          {hooks.map((hook) => {
            const terminal = isTerminal(hook.summary.status);
            const deps = depEdgesFailed ? [] : dependencyNames(depEdges, hook.id);
            const chain = chains[hook.id];
            const category = typeof hook.summary.category === "string" ? hook.summary.category : "";
            const writtenUnresolved = writtenUnresolvedById.get(hook.id);
            return (
              <RowContextMenu
                key={hook.id}
                focus={{ focus_entity_type: "hook", focus_entity_id: hook.id }}
                source={{ type: "hook", id: hook.id, name: hook.name }}
                onCreated={onRelationCreated}
                trigger={<li className="px-3 py-2" />}
              >
                <div
                  className="flex cursor-default items-center gap-2"
                  onClick={(e) => {
                    if ((e.target as HTMLElement).closest("button, a, input")) return;
                    onDetail(hook);
                  }}
                >
                  <span className="min-w-0 truncate font-medium text-foreground" title={hook.name}>
                    {hook.name}
                  </span>
                  {category && <TypeChip className="shrink-0">{category}</TypeChip>}
                  {writtenUnresolved && (
                    <TypeChip
                      className="shrink-0"
                      title={`预计回收：第${writtenUnresolved.expectedResolveChapterNumber}章 ${writtenUnresolved.expectedResolveChapterTitle}`}
                    >
                      {WRITTEN_UNRESOLVED_LABEL}
                    </TypeChip>
                  )}
                  <span className="ml-auto flex shrink-0 items-center gap-0.5">
                    <Button
                      color="default" variant="text"
                      size="small"
                      title="详情"
                      aria-label={`${hook.name} 详情`}
                      onClick={() => onDetail(hook)}
                      icon={<EyeOutlined className="text-sm" />}
                    />
                    <Button
                      color="default" variant="text"
                      size="small"
                      disabled={terminal}
                      title="推进"
                      aria-label={`${hook.name} 推进`}
                      onClick={() => onLifecycle("advance", hook)}
                      icon={<ArrowUpOutlined className="text-sm" />}
                    />
                    <Button
                      color="default" variant="text"
                      size="small"
                      disabled={terminal}
                      title="回收"
                      aria-label={`${hook.name} 回收`}
                      onClick={() => onLifecycle("resolve", hook)}
                      icon={<CheckOutlined className="text-sm" />}
                    />
                    <Button
                      color="default" variant="text"
                      size="small"
                      disabled={terminal}
                      title="废弃"
                      aria-label={`${hook.name} 废弃`}
                      onClick={() => onLifecycle("abandon", hook)}
                      icon={<CloseOutlined className="text-sm" />}
                    />
                    <Button
                      color="default" variant="text"
                      size="small"
                      title="编辑"
                      aria-label={`${hook.name} 编辑`}
                      onClick={() => onEdit(hook)}
                      icon={<EditOutlined className="text-sm" />}
                    />
                    <Button
                      color="default" variant="text"
                      size="small"
                      title="移入回收站"
                      aria-label={`${hook.name} 移入回收站`}
                      onClick={() => onDelete(hook)}
                      icon={<DeleteOutlined className="text-sm" />}
                    />
                  </span>
                </div>
                {deps.length > 0 && (
                  <RefChip
                    onClick={() => onToggleChain(hook)}
                    tone="muted"
                    className="mt-0.5 text-xs"
                  >
                    依赖: {deps.join("、")}
                  </RefChip>
                )}
                {chain?.status === "loading" && (
                  <p className="mt-0.5 text-xs text-muted-foreground">依赖链展开中…</p>
                )}
                {chain?.status === "error" && (
                  <p className="mt-0.5 text-xs text-error-text">依赖链加载失败</p>
                )}
                {chain?.status === "ready" && chain.nodes.length > 1 && (
                  <ul className="mt-1 space-y-0.5 border-l border-border pl-2">
                    {chain.nodes.slice(1).map((n) => (
                      <li key={`${n.depth}-${n.hookId}`} className="text-xs text-muted-foreground">
                        {"　".repeat(n.depth - 1)}
                        {n.name}
                      </li>
                    ))}
                  </ul>
                )}
              </RowContextMenu>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function HookDetailView({ detail }: { detail: EntityDetailRes }) {
  const id = detail.id;
  const status = typeof detail.data.status === "string" ? detail.data.status : "";
  const category = typeof detail.data.category === "string" ? detail.data.category : "";
  const plants = relationsOfType(detail.relations, "plants");
  const advances = relationsOfType(detail.relations, "advances");
  const resolves = relationsOfType(detail.relations, "resolves");
  const deps = dependencyNames(detail.relations, id);
  const dependents = relationsOfType(detail.relations, "depends_on")
    .filter((r) => r.targetId === id)
    .map((r) => r.sourceName ?? r.sourceId);
  const involves = involvesNames(detail.relations, id);
  const expectedResolve =
    typeof detail.data.expected_resolve_node_id === "string"
      ? detail.data.expected_resolve_node_id
      : "";

  return (
    <div className="flex flex-col gap-3 text-sm">
      <div className="flex items-center gap-2">
        <span className="font-medium text-foreground">{detail.name}</span>
        {category && <TypeChip>{category}</TypeChip>}
        {status && (
          <span className="rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
            {HOOK_STATUS_LABEL[status] ?? status}
          </span>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        创建于 {formatTimestamp(detail.createdAt)} · 更新于 {formatTimestamp(detail.updatedAt)}
      </p>
      <RelationBlock
        title="埋点节点"
        items={plants.map((r) => r.sourceName ?? r.sourceId)}
      />
      <RelationBlock
        title="推进节点"
        items={advances.map((r) => r.sourceName ?? r.sourceId)}
      />
      <RelationBlock
        title="回收节点"
        items={resolves.map((r) => r.sourceName ?? r.sourceId)}
      />
      <RelationBlock title="预计回收节点" items={expectedResolve ? [expectedResolve] : []} />
      <RelationBlock title="依赖" items={deps} />
      <RelationBlock title="被依赖（其他伏笔依赖本伏笔）" items={dependents} />
      <RelationBlock title="涉及" items={involves} />
    </div>
  );
}

function RelationBlock({ title, items }: { title: string; items: string[] }) {
  return (
    <div>
      <p className="mb-0.5 text-xs font-medium text-muted-foreground">{title}</p>
      {items.length === 0 ? (
        <p className="text-xs text-muted-foreground/70">无</p>
      ) : (
        <ul className="flex flex-wrap gap-1">
          {items.map((it, i) => (
            <li
              key={`${it}-${i}`}
              className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground"
            >
              {it}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const CREATE_DATA_FIELDS: DetailFieldConfig[] = [
  { key: "category", label: "类别", control: "text" },
  { key: "expected_payoff", label: "预期回收", control: "textarea" },
  {
    key: "payoff_timing",
    label: "回收时机",
    control: "select",
    options: ["immediate", "near_term", "mid_arc", "slow_burn", "endgame"],
    optionsLabels: HOOK_TIMING_LABEL,
  },
  { key: "half_life", label: "半衰期（章数）", control: "number" },
  { key: "is_core", label: "主线伏笔", control: "toggle" },
  { key: "notes", label: "备注", control: "textarea" },
  { key: "expected_resolve_node_id", label: "预计回收节点", control: "outline-node" },
];

function HookDataFields({
  fields,
  data,
  onChange,
  nodeOptions,
}: {
  fields: DetailFieldConfig[];
  data: Record<string, unknown>;
  onChange: (next: Record<string, unknown>) => void;
  nodeOptions: Array<{ id: string; label: string; depth: number }>;
}) {
  return (
    <>
      {fields.map((f) => {
        const controlId = fieldControlId("hook-field", f);
        return (
          <Field key={f.key} label={f.label} id={controlId}>
            <HookDataField
              field={f}
              value={data[f.key]}
              nodeOptions={nodeOptions}
              onValue={(v) => onChange({ ...data, [f.key]: v })}
              id={controlId ?? undefined}
            />
          </Field>
        );
      })}
    </>
  );
}

function HookDataField({
  field,
  value,
  nodeOptions,
  onValue,
  id,
}: {
  field: DetailFieldConfig;
  value: unknown;
  nodeOptions: Array<{ id: string; label: string; depth: number }>;
  onValue: (v: unknown) => void;
  id?: string;
}) {
  switch (field.control) {
    case "textarea":
      return (
        <Input.TextArea
          id={id}
          value={fieldValue({ [field.key]: value }, field.key)}
          onChange={(e) => onValue(e.target.value)}
          rows={2}
        />
      );
    case "number":
      return (
        <Input
          id={id}
          type="number"
          value={fieldValue({ [field.key]: value }, field.key)}
          onChange={(e) => onValue(e.target.value === "" ? undefined : Number(e.target.value))}
        />
      );
    case "select":
      return (
        <Select
          id={id}
          className="w-full"
          value={fieldValue({ [field.key]: value }, field.key)}
          onChange={(v) => onValue(v)}
          options={[
            { value: "", label: "未设置" },
            ...(field.options ?? []).map((opt) => ({
              value: opt,
              label: field.optionsLabels?.[opt] ?? opt,
            })),
          ]}
        />
      );
    case "toggle":
      return (
        <input
          type="checkbox"
          checked={value === true}
          onChange={(e) => onValue(e.target.checked)}
          className="h-4 w-4 accent-primary"
        />
      );
    case "outline-node":
      return (
        <OutlineNodeSelect
          value={fieldValue({ [field.key]: value }, field.key)}
          onChange={onValue}
          nodeOptions={nodeOptions}
        />
      );
    default:
      return (
        <>
          <Input
            id={id}
            value={fieldValue({ [field.key]: value }, field.key)}
            onChange={(e) => onValue(e.target.value)}
            placeholder={
              field.key === "category" ? `如：${HOOK_CATEGORIES.join(" / ")}` : undefined
            }
            list={field.key === "category" ? "hook-category-suggestions" : undefined}
          />
          {field.key === "category" && (
            <SuggestionDatalist id="hook-category-suggestions" options={HOOK_CATEGORIES} />
          )}
        </>
      );
  }
}
