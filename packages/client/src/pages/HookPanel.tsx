// 伏笔面板页（S9.1；替换 T7.1 占位壳）
// 路由：#/hooks（KNOWN_ROUTE_SEGMENTS + TabBar「伏笔」已就绪）
// 数据：GET /api/v1/entity/hook（列表，EntitySummary：summary.status/summary.payoff_timing）+
// GET /api/v1/relation?source_type=hook&relation_type=depends_on&depth=1（全量依赖边，行内「依赖:」展示）；
// 详情 GET /api/v1/entity/hook/:id（relations：plants/advances/resolves/depends_on/involves）
// （布局线框/信息层级/关键交互/状态）
// MVP 简化（backlog #13）：不展示 _health 指标与章节序（埋点章/预计回收章）——位置展示为详情
// relations 的节点 id（plants source_id / resolves / data.expected_resolve_node_id）
// 关键交互：
// - 新建：POST /entity/hook + 有埋点节点再 POST /relation（outline_node → hook，plants）
// - 推进/回收/废弃：复合写确认面板（提案式）——runLifecycleWrite / runAbandonWrite（lib/hook-panel），
// 确认前展示「将写入」内容；回收面板在存在依赖者时额外提示
// - 行操作按钮全部展开（H3）：详情/推进/回收/废弃/编辑/移入回收站，禁止收进 ⋯ 菜单
// - 依赖链：行内「依赖: …」可点击展开递归链（expandDependencyChain：深度 3 + 环守卫）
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

/** 生命周期动作文案（确认面板标题/预览/toast） */
const LIFECYCLE_LABEL: Record<HookLifecycleKind, string> = {
  advance: "推进",
  resolve: "回收",
  abandon: "废弃",
};

/** 终态判定（resolved/abandoned 为生命周期终态——；推进/回收/废弃入口禁用） */
function isTerminal(status: unknown): boolean {
  return status === "resolved" || status === "abandoned";
}

/** 字段值 → 表单字符串（undefined/null → 空串） */
function fieldValue(form: Record<string, unknown>, key: string): string {
  const v = form[key];
  return v === undefined || v === null ? "" : String(v);
}

/** 依赖链展开状态（行内「依赖: …」点击；key = 伏笔 id） */
interface ChainState {
  status: "loading" | "ready" | "error";
  nodes: DepChainNode[];
}

export default function HookPanel() {
  const [items, setItems] = useState<EntitySummary[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  // 数据变更信号（问题 1）：AI 提案确认写库 / MainToolbar 刷新按钮 → 重拉列表 + 依赖边
  // （AI 可能新建/推进/回收伏笔；ref 守卫防首帧重复拉）
  useDataRefresh(() => setReloadTick((t) => t + 1));
  /** 全量 depends_on 边（GET /relation 一次拉全；行内「依赖:」与依赖者计数用；失败不阻塞列表） */
  const [depEdges, setDepEdges] = useState<RelationSummaryItem[]>([]);
  const [depEdgesFailed, setDepEdgesFailed] = useState(false);
  /**
   * 「已写未回收」伏笔（服务端已判定；行标记 + 筛选的数据源）。
   * **失败不清空**：保留上一次成功的数据，否则行内徽标会在一次网络抖动后凭空消失；
   * 失败态另由 `writtenUnresolvedFailed` 承载（筛选开启时列表区给错误条 + 重试）。
   */
  const [writtenUnresolved, setWrittenUnresolved] = useState<WrittenUnresolvedHookItem[]>([]);
  const [writtenUnresolvedFailed, setWrittenUnresolvedFailed] = useState(false);
  /** 「已写未回收」单独的重试信号（只重拉这一个端点，不动列表 / 依赖边） */
  const [writtenRetryTick, setWrittenRetryTick] = useState(0);
  /** 只看已写未回收（组件态：不写 localStorage、不进 URL，刷新即清） */
  const [onlyWrittenUnresolved, setOnlyWrittenUnresolved] = useState(false);

  // 详情对话框（relations 全览）
  const [detailTarget, setDetailTarget] = useState<EntityDetailRes | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  // 复合写确认面板（推进/回收/废弃）
  const [lifecycleTarget, setLifecycleTarget] = useState<EntityDetailRes | null>(null);
  const [lifecycleKind, setLifecycleKind] = useState<HookLifecycleKind>("advance");
  const [lifecycleNodeId, setLifecycleNodeId] = useState("");
  const [lifecycleDesc, setLifecycleDesc] = useState("");
  const [lifecycleError, setLifecycleError] = useState<string | null>(null);
  const [lifecycleSubmitting, setLifecycleSubmitting] = useState(false);

  // 编辑对话框（data 表单，同 EntityDetail）
  const [editTarget, setEditTarget] = useState<EntityDetailRes | null>(null);
  const [editForm, setEditForm] = useState<Record<string, unknown> | null>(null);
  /** 编辑弹窗的未提交判定（与保存按钮同一份 `diffData` 口径，不另算一套） */
  const editDirty =
    editTarget !== null && editForm !== null && diffData(editTarget.data, editForm) !== null;
  const [editError, setEditError] = useState<string | null>(null);
  const [editSaving, setEditSaving] = useState(false);

  // 新建对话框
  const [createOpen, setCreateOpen] = useState(false);
  const [createName, setCreateName] = useState("");
  const [createData, setCreateData] = useState<Record<string, unknown>>({});
  const [createPlantNodeId, setCreatePlantNodeId] = useState("");
  const [createError, setCreateError] = useState<string | null>(null);
  const [createSubmitting, setCreateSubmitting] = useState(false);

  // 依赖链展开（行内「依赖: …」点击）
  const [chains, setChains] = useState<Record<string, ChainState>>({});

  const config = useProjectStore((s) => s.config);
  const outline = useProjectStore((s) => s.outline);
 // 节点选择器只列章（卡片 1.3：伏笔锚点仅章——卷/场景写入必 400，不入选项）
  const nodeOptions = chapterNodeOptions(outline);
  const writtenUnresolvedById = writtenUnresolvedByHookId(writtenUnresolved);
  const visibleItems =
    items === null
      ? null
      : filterWrittenUnresolved(items, writtenUnresolvedById, onlyWrittenUnresolved);
  const groups: HookGroups | null = visibleItems === null ? null : groupHooksByStatus(visibleItems);
  // 只过滤镜列表区的三态（判定单源 = hookPanelWrittenState）：失败 ≠ 没有命中
  const writtenState = hookPanelWrittenState({
    failed: writtenUnresolvedFailed,
    enabled: onlyWrittenUnresolved,
    count: visibleItems?.length ?? 0,
  });

  // 列表加载（reloadTick 驱动重试/刷新；卸载或重载丢弃过期响应）
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setDepEdgesFailed(false);
    // 重载后旧依赖链状态失效（伏笔可能已删除/关系变化）——清空避免残留展开
    setChains({});
    // 列表 + 全量依赖边并行（互不依赖；依赖边失败仅降级隐藏「依赖:」列）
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

  // 「已写未回收」（行标记 + 筛选）：独立 effect —— 列表刷新与失败重试共用这一条链路，
  // 重试只重拉本端点（`writtenRetryTick`），不连带重拉列表 / 依赖边
  useEffect(() => {
    let cancelled = false;
    void getWrittenUnresolvedHooks()
      .then((res) => {
        if (cancelled) return;
        setWrittenUnresolved(res.items);
        setWrittenUnresolvedFailed(false);
      })
      .catch(() => {
        // 失败只置标记：数据保留上一次成功的结果（清空 = 行内徽标静默消失）
        if (!cancelled) setWrittenUnresolvedFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [reloadTick, writtenRetryTick]);

  // 大纲未加载时兜底拉取（新建/面板节点选择器依赖；项目打开时已加载，防御直达路由场景）
  useEffect(() => {
    if (useProjectStore.getState().outline === null && useProjectStore.getState().config !== null) {
      void useProjectStore.getState().loadOutline();
    }
  }, []);

  // ============ 详情 ============

  /** 打开详情（GET 详情；relations 全览） */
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

  // ============ 推进/回收/废弃（复合写确认面板） ============

  /** 打开复合写面板：先拉详情（delta 的 from = 当前 data.status，自动取） */
  async function openLifecycle(kind: HookLifecycleKind, hook: EntitySummary) {
    setLifecycleTarget(null);
    setLifecycleError(null);
    setLifecycleDesc("");
    try {
      const detail = await getEntityDetail("hook", hook.id);
      // 默认节点：current_position（锚点口径；须在树中存在且未软删且为章）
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

  /** 复合写确认：按动作走 runLifecycleWrite / runAbandonWrite → toast → 刷新 */
  async function handleLifecycleConfirm() {
    const detail = lifecycleTarget;
    if (!detail || lifecycleSubmitting) return;
    const kind = lifecycleKind;
    setLifecycleSubmitting(true);
    setLifecycleError(null);
    try {
      if (kind === "abandon") {
        // 废弃锚点：current_position（须为章）优先，退化树末章（anchorNodeForAbandon，同 executor 语义）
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

  // ============ 编辑（data 表单） ============

  /** 打开编辑对话框：拉详情 → 表单初始化为 data 副本 */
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

  /** 编辑保存：diffData 只提交变更字段（PUT partial 浅合并） */
  async function handleEditSave() {
    // 未就绪 / 保存中：本次不产生保存 ⇒ 返回 false，Ctrl+S 据此不存档（undefined 会被当成成功）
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
      return false; // 保存失败：Ctrl+S 据此不生成备份
    } finally {
      setEditSaving(false);
    }
  }

  /**
   * 关闭编辑弹窗的**唯一**入口（`Esc` / 遮罩 / 「取消」三条路共用）：在途不可关；
   * 有未保存改动先确认，不静默丢草稿（脏判定复用保存侧的 `diffData`，不另算一套）。
   */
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

  // Ctrl/Cmd+S 保存（B2）：仅编辑对话框打开时参与（其余情况快捷键落到下层/原生）
  useSaveShortcut(() => handleEditSave(), editTarget !== null);

  // ============ 新建 ============

  /** 新建提交：POST /entity/hook → 有埋点节点再 POST /relation（plants）→ toast + 刷新 */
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
      // 有埋点节点才建 plants 关系（新建交互）；新伏笔 id 必不存在同三元组——
      // 失败（如节点已软删 400）不阻塞创建：提示后刷新，可后续在详情补关联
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

  // ============ 软删 ============

  /** 软删直接执行（H2：不再弹二次确认）：DELETE → toast（级联计数）→ 刷新 */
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

  // ============ 依赖链展开 ============

  /**
   * 行内「依赖: …」点击展开/收起递归链：
   * BFS 按需 fetch 各伏笔详情累积 depends_on 边（层级 ≤ 展示深度），环守卫防死循环；
   * 名称优先详情 name，未 fetch 到的层级用关系的 targetName 兜底
   */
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
        // 展示深度内的节点才需要取下一层边；更深层名称已由边 targetName 兜底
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

  // ============ 渲染 ============

  return (
    <section>
      {/* 页头（统一壳）：标题 + 控件行（左 = 「只看已写未回收」；右 = 新建）+ 分割线 */}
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

      {/* 错误横幅（列表请求失败 → 重试） */}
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

      {/* 加载骨架（分组骨架—— 状态） */}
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

      {/* 空态（原文） */}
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

      {/* 筛选开启且检测失败：错误条 + 重试（只重拉这一个端点），**不渲染「没有命中」**
          ——失败与「真的没命中」是两件事；列表区沿用上一次成功的数据（不凭空清空） */}
      {writtenState === "error" && (
        <ErrorBanner
          className="mb-3"
          layout="row"
          message="已写未回收检测失败"
          onRetry={() => setWrittenRetryTick((t) => t + 1)}
        />
      )}

      {/* 筛选无命中（组件态筛掉全部命中；分组卡照旧显示，只加一句提示 + 清筛入口） */}
      {writtenState === "empty" && items !== null && items.length > 0 && (
        <div className="mb-3 flex items-center gap-2 text-sm text-muted-foreground">
          <span>没有命中「{WRITTEN_UNRESOLVED_LABEL}」的伏笔。</span>
          <Button size="small" onClick={() => setOnlyWrittenUnresolved(false)}>
            清空筛选
          </Button>
        </div>
      )}

      {/* 分组列表（活跃/已回收/已废弃—— 线框） */}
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

      {/* 新建伏笔对话框：name + data 表单 + 埋点节点选择（新建交互） */}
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

      {/* 详情对话框：relations 全览（埋点/推进/回收节点 id + 依赖链 + involves） */}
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

      {/* 推进/回收/废弃复合写确认面板（提案式确认交互） */}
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
              {/* 将写入预览（提案式确认：确认前展示写入内容） */}
              <div className="rounded-md border border-primary/25 bg-primary/5 px-3 py-2 text-sm">
                <p className="font-medium text-foreground">将写入：</p>
                <p className="mt-1 text-muted-foreground">
                  status → {LIFECYCLE_STATUS[lifecycleKind]}
                  {lifecycleKind === "advance" && " + 推进关系"}
                  {lifecycleKind === "resolve" && " + 回收关系"}
                  {" + 同步 status"}
                </p>
                {/* 回收依赖者提示（S3 降级：depends_on 边加载失败时无法确认依赖者，明示不可用） */}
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

      {/* 编辑对话框：data 表单（同 EntityDetail，含 status 受控枚举） */}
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

// ============ 子组件 ============

/** 分组卡片（活跃/已回收/已废弃；行主信息 = name + category 徽标 + 直接操作按钮 + 依赖链） */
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
  /** 已写未回收伏笔（id → 条目）：命中行带标记，`title` 给出预计回收章 */
  writtenUnresolvedById: Map<string, WrittenUnresolvedHookItem>;
  depEdges: RelationSummaryItem[];
  depEdgesFailed: boolean;
  chains: Record<string, ChainState>;
  onToggleChain: (hook: EntitySummary) => void;
  onDetail: (hook: EntitySummary) => void;
  onLifecycle: (kind: HookLifecycleKind, hook: EntitySummary) => void;
  onEdit: (hook: EntitySummary) => void;
  onDelete: (hook: EntitySummary) => void;
  /** 建立关联成功后的数据刷新（页面 reloadTick+1） */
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
              // 行级右键菜单：注入会话上下文（focus_entity_type=hook）+ 建立关联
              // （源端点按行实体类型预填）；操作按钮全部展开（H3）不受影响
              <RowContextMenu
                key={hook.id}
                focus={{ focus_entity_type: "hook", focus_entity_id: hook.id }}
                source={{ type: "hook", id: hook.id, name: hook.name }}
                onCreated={onRelationCreated}
                trigger={<li className="px-3 py-2" />}
              >
                {/* 双击行 = 详情（行级交互模式契约；1-4 补齐——按钮区/依赖链等交互元素不触发） */}
                <div
                  className="flex cursor-default items-center gap-2"
                  onDoubleClick={(e) => {
                    if ((e.target as HTMLElement).closest("button, a, input")) return;
                    onDetail(hook);
                  }}
                >
                  <span className="min-w-0 truncate font-medium text-foreground" title={hook.name}>
                    {hook.name}
                  </span>
                  {category && <TypeChip className="shrink-0">{category}</TypeChip>}
                  {/* 「已写未回收」标记（服务端已判定：预计回收章写过正文却仍未回收）；`title` 给预计回收章 */}
                  {writtenUnresolved && (
                    <TypeChip
                      className="shrink-0"
                      title={`预计回收：第${writtenUnresolved.expectedResolveChapterNumber}章 ${writtenUnresolved.expectedResolveChapterTitle}`}
                    >
                      {WRITTEN_UNRESOLVED_LABEL}
                    </TypeChip>
                  )}
                  {/* 操作按钮全部展开（H3：禁止收进 ⋯ 二级展开；图标 + title/aria-label）；
                      AskAiButton 已移除——右键菜单替代 */}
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
                {/* 依赖链行（行内「依赖: …」可点击展开递归链） */}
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

/** 详情视图：元信息 + relations 分区（埋点/推进/回收节点 id + 依赖链 + involves） */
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
        {/* 分类 = 枚举/自由文本分类，走中性 type-badge（不是用户标签，不上 tint）；
            状态是同组元信息但另属状态语义，保持灰底字色现状 */}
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
      {/* 埋点/回收位置（MVP：节点 id；章节序后续迭代服务端现推——backlog #13） */}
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

/** relations 分区块（空态「无」） */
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

// ============ 表单控件 ============

/** 新建对话框的 data 字段配置（不含 status——创建即埋设；不含 expected_resolve_node_id 之外的引用） */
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

/** 伏笔 data 字段控件组（新建/编辑共用；字段出现与否由 data 决定——与实体详情页同语义） */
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

/** 单个 data 字段控件（text/textarea/number/select/toggle/outline-node——同 EntityDetail FormField 控件集） */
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
  /** 控件 id（标签由调用点的 `Field` 关联；toggle / outline-node 分支无单选输入，忽略它） */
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
    // toggle（原生 checkbox）/ outline-node（节点选择器）是复合形态，不接 id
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

/** 大纲节点选择器（新建埋点/推进回收节点/expected_resolve_node_id 共用；选项来自 outline store 的树） */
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
