// 时间轴列表页（C3；G2.3 双实体重构；行级交互对齐大纲）
// 路由：#/timeline（1 段 → 列表页）；#/timeline/:id 详情页见 TimelineDetail.tsx（C4，main.tsx 2 段分支）
// 数据（G2 双实体，「路由与数据」）：
// GET /api/v1/entity/timepoint（时间点实体，恒按 sort_order 升序——组间顺序，拖拽为权威）
// + GET /api/v1/entity/event（事件实体，恒按 sort_order 升序——组内排序键，拖拽为权威）
// + GET /api/v1/relation?source_type=timepoint&relation_type=occurs_at&depth=1（挂载边，
// timepoint → event 1:n——构建 eventId → timepointId 挂载映射）
// + GET /api/v1/relation?source_type=event&relation_type=occurs_in&depth=1（全量锚定边，
// 行内「N 节点」计数——同 HookPanel depEdges 模式）
// （G2 布局线框/双实体模型/双入口/双轨拖拽/信息层级/状态；行操作）
// 关键交互（G2 +）：
// - 新建时间点：POST /entity/timepoint（name = 时间标签文本）→ 时间轴末尾追加
// - 新建事件（双入口）：顶部「+ 新建事件」= 不挂载（入未挂载区）；组尾「+ 在此时间点新建事件」=
// POST /entity/event + POST /relation（timepoint → event，occurs_at 挂载该时间点）
// - 拖拽（双轨）：时间点整组 = PUT /entity/timepoint/:id/move（只重排组间序，内部事件不动）；
// 事件单条 = 同组 PUT /entity/event/:id/move；跨组 POST /entity/event/:id/move_to（改挂载+重排）
// - 行级交互：单击事件行 = 详情（#/timeline/:id）、单击组标题行 = 时间点详情
// （#/timepoints/:id 通用实体详情页，一级化）、点击事件名/时间点名 = 行内编辑
// （PUT /entity/event/:id { name } / PUT /entity/timepoint/:id { name }）；「详情/编辑/重命名」
// 按钮已移除（只留删除；AskAiButton 已移除——右键菜单替代）
// - AI 排序（F9）：注入聊天预设指令（工具名 propose_reorder_timepoints 保证出现——LLM 依赖
// 工具名发现）→ 提案卡确认后 Executor 重排 timepoint.sort_order → notifyDataChanged → 本页
// useDataRefresh 自动重拉（无需本页处理刷新）
// - 数据刷新：useDataRefresh 订阅 dataVersion（AI 提案确认写库 / MainToolbar 刷新按钮）
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Button, Input, Select } from "antd";
import { OrderedListOutlined, SearchOutlined } from "@ant-design/icons";
import { MAX_ENTITY_LIST_LIMIT, MAX_ENTITY_NAME_CHARS } from "@whispering233/ai-editor-shared";
import type { EntitySummary } from "@whispering233/ai-editor-shared";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { skeletonClass } from "@/lib/styles";
import { ErrorBanner } from "@/components/ui/error-banner";
import { Field } from "@/components/ui/field";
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
  listEntities,
  listRelations,
  moveEntityEvent,
  moveEntityEventTo,
  moveEntityTimepoint,
  updateEntity,
  type RelationSummaryItem,
} from "../lib/api";
import {
  applyTagSuggestion,
  collectEventTags,
  filterEventsByTag,
  filterEventsByName,
  parseTagsInput,
  suggestTags,
} from "../lib/timeline";
import { buildOccursAtRelationBody } from "../lib/timeline-detail";
import { flattenTree } from "../lib/outline-tree";
import { focusNewItem } from "../lib/new-item-focus";
import { cn } from "../lib/utils";
import { Timeline as TimelineView } from "../components/timeline/Timeline";
import { TagSuggest } from "../components/timeline/TagSuggest";
import { navigate } from "../hooks/use-route";
import { useDataRefresh } from "../hooks/use-data-refresh";
import { useProjectStore } from "../stores/project";
import { useChatStore } from "../stores/chat";
import { useUiStore } from "../stores/ui";
import { SaveError } from "@/components/ui/save-error";
import { HIGHLIGHT_CLEAR_MS } from "../lib/ui-timing";

/** 事件表单（新建/编辑共用；G2：time_label 已移除——时间标签 = 时间点挂载；tags 为输入框字符串） */
interface EventForm {
  name: string;
  description: string;
  tagsInput: string;
}

const EMPTY_FORM: EventForm = { name: "", description: "", tagsInput: "" };

/** 软删目标（H1：事件与时间点共用同一处理函数，kind 决定 DELETE 实体类型） */
type DeleteTarget =
  { kind: "event"; entity: EntitySummary } | { kind: "timepoint"; entity: EntitySummary };

export default function Timeline() {
  // 时间点 / 事件列表（双实体，均按 sort_order 升序）
  const [timepoints, setTimepoints] = useState<EntitySummary[] | null>(null);
  const [items, setItems] = useState<EntitySummary[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  // 数据变更信号（同 HookPanel）：AI 提案确认写库 / MainToolbar 刷新按钮 → 重拉全部
  useDataRefresh(() => setReloadTick((t) => t + 1));
  /** 全量 occurs_at 挂载边（GET /relation 一次拉全；构建挂载映射；失败降级空数组——
   * 事件全部视为未挂载——不阻塞列表） */
  const [occursAtEdges, setOccursAtEdges] = useState<RelationSummaryItem[]>([]);
  const [occursAtFailed, setOccursAtFailed] = useState(false);
  /** 全量 occurs_in 边（行内「N 节点」计数；失败降级隐藏——不阻塞列表） */
  const [occursEdges, setOccursEdges] = useState<RelationSummaryItem[]>([]);
  const [occursEdgesFailed, setOccursEdgesFailed] = useState(false);

  // 标签筛选（tag 从当前列表聚合；activeTag null = 全部）
  const [activeTag, setActiveTag] = useState<string | null>(null);
  // 按名筛选（与标签筛选 AND；空串 = 不过滤）
  const [nameQuery, setNameQuery] = useState("");

  // 标签建议池（F8：已存在标签全集，供表单 tags 输入建议；列表不足满页直接聚合已拉数据，
  // 达到默认 limit 说明可能截断 → 补拉上限量；补拉失败静默降级用已拉列表聚合）
  const [tagPool, setTagPool] = useState<string[]>([]);

  // 新建对话框（G2 双入口：createTimepointId 非空 = 组尾「+ 在此时间点新建事件」预挂载）
  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState<EventForm>(EMPTY_FORM);
  const [createTimepointId, setCreateTimepointId] = useState<string | null>(null);
  const [createNodeId, setCreateNodeId] = useState("");
  const [createError, setCreateError] = useState<string | null>(null);
  const [createSubmitting, setCreateSubmitting] = useState(false);

  // 新建时间点对话框
  const [tpCreateOpen, setTpCreateOpen] = useState(false);
  const [tpName, setTpName] = useState("");
  const [tpError, setTpError] = useState<string | null>(null);
  const [tpSubmitting, setTpSubmitting] = useState(false);
  /** 新建成功待聚焦的时间点 id（A2：滚动到位 + 高亮 + 键盘焦点落组标题行；3s 后清除） */
  const [newTimepointId, setNewTimepointId] = useState<string | null>(null);
  /** 已聚焦过的新建时间点 id（一次性守卫：数据重拉不重复聚焦抢焦点） */
  const focusedNewTimepointRef = useRef<string | null>(null);

  // 新建时间点聚焦（A2）：新组已渲染（数据重拉完成）→ 下一帧滚动 + 聚焦；
  // 标签筛选命中不到新组 → focusNewItem 返回 false，静默忽略
  useEffect(() => {
    if (newTimepointId === null || focusedNewTimepointRef.current === newTimepointId) return;
    const t = setTimeout(() => {
      if (focusNewItem(`[data-timepoint-id="${newTimepointId}"]`))
        focusedNewTimepointRef.current = newTimepointId;
    }, 0);
    return () => clearTimeout(t);
  }, [newTimepointId, timepoints]);

  // 新建时间点高亮自动消失（3s）
  useEffect(() => {
    if (newTimepointId === null) return;
    const t = setTimeout(() => setNewTimepointId(null), HIGHLIGHT_CLEAR_MS);
    return () => clearTimeout(t);
  }, [newTimepointId]);

  const config = useProjectStore((s) => s.config);
  const outline = useProjectStore((s) => s.outline);
  const nodeOptions = flattenTree(outline?.children ?? []);
  const sendMessage = useChatStore((s) => s.sendMessage);

  // 四路并行：时间点 / 事件 / occurs_at 挂载边 / occurs_in 锚定边。
  // Promise.allSettled 统一收口 loading：全部完成才结束骨架（G1 同式）；各请求错误按语义分别处理：
  // 时间点或事件失败 → error 横幅（重试全部）；occurs_at/occurs_in 失败 → 降级不阻塞。
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setOccursAtFailed(false);
    setOccursEdgesFailed(false);
    void Promise.allSettled([
      listEntities("timepoint", {})
        .then((res) => {
          if (!cancelled) setTimepoints(res.items);
        })
        .catch((err) => {
          if (!cancelled) {
            setTimepoints(null);
            setError(err instanceof ApiError ? err.code : CLIENT_NETWORK_ERROR);
          }
        }),
      listEntities("event", {})
        .then((res) => {
          if (!cancelled) {
            setItems(res.items);
            // 标签建议池：先聚合已拉列表；满页（items 达到服务端 echo 的 limit，默认值——可能截断）
            // → 补拉上限量聚合，避免标签池不全（F8）；补拉失败静默降级用已拉列表聚合
            setTagPool(collectEventTags(res.items));
            if (res.items.length >= res.limit) {
              void listEntities("event", { limit: MAX_ENTITY_LIST_LIMIT })
                .then((full) => {
                  if (!cancelled) setTagPool(collectEventTags(full.items));
                })
                .catch(() => {
                  // 补拉失败静默：标签池不全只是建议少，不阻塞表单（失败静默）
                });
            }
          }
        })
        .catch((err) => {
          if (!cancelled) {
            setItems(null);
            setError(err instanceof ApiError ? err.code : CLIENT_NETWORK_ERROR);
          }
        }),
      listRelations({ source_type: "timepoint", relation_type: "occurs_at", depth: 1 })
        .then((res) => {
          if (!cancelled) setOccursAtEdges(res.relations);
        })
        .catch(() => {
          if (!cancelled) setOccursAtFailed(true);
        }),
      listRelations({ source_type: "event", relation_type: "occurs_in", depth: 1 })
        .then((res) => {
          if (!cancelled) setOccursEdges(res.relations);
        })
        .catch(() => {
          if (!cancelled) setOccursEdgesFailed(true);
        }),
    ]).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [reloadTick]);

  // 大纲未加载时兜底拉取（节点选择器依赖；项目打开时已加载，防御直达路由场景——同 HookPanel）
  useEffect(() => {
    if (useProjectStore.getState().outline === null && useProjectStore.getState().config !== null) {
      void useProjectStore.getState().loadOutline();
    }
  }, []);

  // ============ 新建时间点（G2 双入口之一） ============

  /** 新建时间点提交：POST /entity/timepoint（name = 时间标签文本）→ toast + 刷新（时间轴末尾追加） */
  async function handleCreateTimepoint(e: FormEvent) {
    e.preventDefault();
    const name = tpName.trim();
    if (!name) {
      setTpError("请输入名称");
      return;
    }
    setTpSubmitting(true);
    setTpError(null);
    try {
      const res = await createEntity("timepoint", { name });
      useUiStore.getState().showToast(`已创建时间点《${name}》`);
      setTpCreateOpen(false);
      setTpName("");
      setNewTimepointId(res.id); // A2：新建即聚焦（滚动 + 高亮 + 键盘焦点）
      setReloadTick((t) => t + 1);
    } catch (err) {
      setTpError(err instanceof ApiError ? err.message : "创建失败，请重试");
    } finally {
      setTpSubmitting(false);
    }
  }

  // ============ 新建事件（G2 双入口：顶部不挂载 / 组尾预挂载） ============

  /**
   * 新建提交：POST /entity/event → 预挂载时间点（createTimepointId 非空）→ 有锚点节点再
   * POST /relation（occurs_in）→ toast + 刷新。
   * 挂载/锚定失败不阻塞创建——提示后刷新，可后续拖拽/详情补（同 HookPanel 埋点失败语义）。
   */
  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    const name = createForm.name.trim();
    if (!name) {
      setCreateError("请输入名称");
      return;
    }
    setCreateSubmitting(true);
    setCreateError(null);
    try {
      const data: Record<string, unknown> = {};
      if (createForm.description.trim() !== "") data.description = createForm.description.trim();
      const tags = parseTagsInput(createForm.tagsInput);
      if (tags.length > 0) data.tags = tags;
      const res = await createEntity("event", { name, data });
      // 组尾新建：occurs_at 挂载到该时间点（timepoint → event，G2）；失败 → 事件入未挂载区可拖拽补
      if (createTimepointId !== null) {
        try {
          await createRelation(buildOccursAtRelationBody(createTimepointId, res.id));
        } catch (relErr) {
          useUiStore
            .getState()
            .showToast(
              `已创建事件《${name}》，但挂载到时间点失败：${relErr instanceof ApiError ? relErr.message : "未知错误"}`,
              "error",
            );
          setCreateOpen(false);
          setCreateForm(EMPTY_FORM);
          setCreateTimepointId(null);
          setCreateNodeId("");
          setReloadTick((t) => t + 1);
          return;
        }
      }
      // 有锚点节点才建 occurs_in 关系（新建交互）
      if (createNodeId !== "") {
        try {
          await createRelation({
            source_type: "event",
            source_id: res.id,
            target_type: "outline_node",
            target_id: createNodeId,
            relation_type: "occurs_in",
          });
        } catch (relErr) {
          useUiStore
            .getState()
            .showToast(
              `已创建事件《${name}》，但节点关联失败：${relErr instanceof ApiError ? relErr.message : "未知错误"}`,
              "error",
            );
          setCreateOpen(false);
          setCreateForm(EMPTY_FORM);
          setCreateTimepointId(null);
          setCreateNodeId("");
          setReloadTick((t) => t + 1);
          return;
        }
      }
      useUiStore.getState().showToast(`已创建事件《${name}》`);
      setCreateOpen(false);
      setCreateForm(EMPTY_FORM);
      setCreateTimepointId(null);
      setCreateNodeId("");
      setReloadTick((t) => t + 1);
    } catch (err) {
      setCreateError(err instanceof ApiError ? err.message : "创建失败，请重试");
    } finally {
      setCreateSubmitting(false);
    }
  }

  // ============ 行内编辑（点击事件名/时间点名行内编辑，替代原「编辑/重命名」按钮） ============

  /** 事件名行内编辑提交：PUT /entity/event/:id { name }；失败 toast 后 rethrow——组件保持编辑态 + 保留输入值（对齐大纲 editFailureRecovery） */
  async function handleEditEventName(id: string, name: string) {
    try {
      await updateEntity("event", id, { name });
      useUiStore.getState().showToast("已保存");
      setReloadTick((t) => t + 1);
    } catch (err) {
      useUiStore
        .getState()
        .showToast(
          err instanceof ApiError ? `保存失败：${err.message}` : "保存失败，请重试",
          "error",
        );
      throw err; // 失败 rethrow——组件 catch 保持编辑态 + 保留输入值（可修正后重试）
    }
  }

  // ============ 软删 ============

  /** 软删直接执行（H2：不再弹二次确认）：DELETE → toast（级联计数）→ 刷新（事件与时间点共用） */
  async function handleDelete(target: DeleteTarget) {
    try {
      const res = await deleteEntity(target.kind, target.entity.id);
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

  // ============ 双轨拖拽（G2：页面负责 move 调用——成功/失败 toast + 刷新回滚） ============

  /** 时间点整组移动：PUT /entity/timepoint/:id/move（只重排组间序）；失败 → toast + 重拉回滚 */
  async function handleMoveTimepoint(id: string, order: number) {
    try {
      await moveEntityTimepoint(id, { order });
      useUiStore.getState().showToast("已调整时间点顺序");
    } catch (err) {
      useUiStore
        .getState()
        .showToast(
          err instanceof ApiError ? `排序失败：${err.message}` : "排序失败，请重试",
          "error",
        );
    } finally {
      setReloadTick((t) => t + 1);
    }
  }

  /** 事件同组重排：PUT /entity/event/:id/move */
  async function handleMoveEvent(id: string, order: number) {
    try {
      await moveEntityEvent(id, { order });
      useUiStore.getState().showToast("已调整事件顺序");
    } catch (err) {
      useUiStore
        .getState()
        .showToast(
          err instanceof ApiError ? `排序失败：${err.message}` : "排序失败，请重试",
          "error",
        );
    } finally {
      setReloadTick((t) => t + 1);
    }
  }

  /** 事件跨组改挂载：POST /entity/event/:id/move_to（timepointId null = 移出到未挂载区） */
  async function handleMoveEventTo(id: string, timepointId: string | null, order: number) {
    try {
      await moveEntityEventTo(id, { timepoint_id: timepointId, order });
      useUiStore
        .getState()
        .showToast(timepointId === null ? "已移至未挂载区" : "已调整事件挂载与顺序");
    } catch (err) {
      useUiStore
        .getState()
        .showToast(
          err instanceof ApiError ? `操作失败：${err.message}` : "操作失败，请重试",
          "error",
        );
    } finally {
      setReloadTick((t) => t + 1);
    }
  }

  /** 时间点重命名：PUT /entity/timepoint/:id { name }；失败 toast 后 rethrow——组件保持编辑态 + 保留输入值（对齐大纲 editFailureRecovery） */
  async function handleRenameTimepoint(id: string, name: string) {
    try {
      await updateEntity("timepoint", id, { name });
      useUiStore.getState().showToast("已重命名");
      setReloadTick((t) => t + 1);
    } catch (err) {
      useUiStore
        .getState()
        .showToast(
          err instanceof ApiError ? `重命名失败：${err.message}` : "重命名失败，请重试",
          "error",
        );
      throw err; // 失败 rethrow——组件 catch 保持编辑态 + 保留输入值（可修正后重试）
    }
  }

  /** 组尾「+ 在此时间点新建事件」：打开新建对话框并预挂载该时间点（G2 双入口） */
  function openCreateInTimepoint(timepointId: string) {
    setCreateForm(EMPTY_FORM);
    setCreateNodeId("");
    setCreateError(null);
    setCreateTimepointId(timepointId);
    setCreateOpen(true);
  }

  /** 顶部「+ 新建事件」：不挂载（事件入未挂载区，可后续拖拽挂载） */
  function openCreateEvent() {
    setCreateForm(EMPTY_FORM);
    setCreateNodeId("");
    setCreateError(null);
    setCreateTimepointId(null);
    setCreateOpen(true);
  }

  // ============ AI 排序（F9，「AI 排序入口」） ============

  /**
   * AI 排序：向聊天注入预设指令（工具名 propose_reorder_timepoints 保证出现——LLM 依赖工具名发现；
   * G2：事件不再带 time_label，语义序载体变为时间点实体）；
   * agent 循环中 LLM 读取时间点列表（name = 时间标签文本）→ 调工具生成排序提案 → 提案卡展示预览 →
   * 用户确认后 Executor 校验并重排 timepoint.sort_order → notifyDataChanged → 本页 useDataRefresh 自动重拉。
   * 无项目态按钮已禁用（config === null），此处为状态层双保险。
   */
  function handleAiSort() {
    if (config === null) return;
    sendMessage(
      "请按时间标签的语义先后顺序对时间轴时间点排序，并使用 propose_reorder_timepoints 工具生成排序提案。",
    );
  }

  // ============ 渲染 ============

  const tagOptions = items === null ? [] : collectEventTags(items);
  const visible =
    items === null
      ? null
      : filterEventsByName(filterEventsByTag(items, activeTag), nameQuery);
  /** 两个筛选（标签 / 按名）任一命中「筛了但没结果」——列表区让位给空态 */
  const filterEmpty = visible !== null && visible.length === 0 && (activeTag !== null || nameQuery.trim() !== "");
  const occursCount = (id: string): number =>
    occursEdgesFailed ? 0 : occursEdges.filter((r) => r.sourceId === id).length;
  const hasOccursData = !occursEdgesFailed;
  // 标签建议（F8）：按新建表单当前输入匹配标签池（suggestTags 空段不匹配 → 无建议区）
  const createSuggestions = suggestTags(createForm.tagsInput, tagPool);

  /** 点选建议填入（F8，新建表单）：替换最后一段 + 追加逗号；输入框焦点由 TagSuggest onMouseDown 保持 */
  function pickCreateTag(tag: string) {
    setCreateForm((f) => ({ ...f, tagsInput: applyTagSuggestion(f.tagsInput, tag) }));
  }

  // 滚动结构（G1）：页面分「固定区 + 滚动区」两段——header/标签筛选器恒固定，
  // 仅列表区独立滚动（占满 MainPanel 内容区高度：h-full 相对 flex-1 min-h-0 父级生效）；
  // 错误横幅/骨架/空态/列表归滚动区（替代列表位置语义）
  return (
    <section className="flex h-full min-h-0 flex-col">
      {/* 页头（统一壳）：标题 + 控件行（左=标签筛选；右=AI 排序/新建事件/新建时间点）+ 分割线；
          恒在滚动区外（列表滚动时筛选与操作均可见） */}
      <PageHeader
        title="时间轴"
        controls={
          <>
            {/* 按名筛选（最左，`search-input` 形态）：与标签筛选 AND 叠加 */}
            <div className="w-48 shrink-0">
              <Input
                prefix={<SearchOutlined />}
                allowClear
                value={nameQuery}
                onChange={(e) => setNameQuery(e.target.value)}
                placeholder="搜索事件…"
                aria-label="搜索事件"
              />
            </div>
            {items !== null && items.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => setActiveTag(null)}
                  className={cn(
                    "rounded-full border px-2.5 py-0.5 text-xs transition-colors",
                    activeTag === null
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-muted text-muted-foreground hover:text-foreground",
                  )}
                >
                  全部
                </button>
                {tagOptions.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => setActiveTag((cur) => (cur === tag ? null : tag))}
                    className={cn(
                      "rounded-full border px-2.5 py-0.5 text-xs transition-colors",
                      activeTag === tag
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-muted text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {tag}
                  </button>
                ))}
              </>
            )}
            <span className="ml-auto flex items-center gap-2">
              {/* AI 排序：注入聊天预设指令（F9）；无项目禁用——外层 span 承载 title 提示
              （按钮 disabled 态 pointer-events-none 吞掉 hover，原生 title 不弹） */}
              <span
                className={cn(!config && "cursor-not-allowed")}
                title={config ? undefined : "请先打开项目"}
              >
                <Button disabled={!config} onClick={handleAiSort} aria-label="AI 排序">
                  <OrderedListOutlined className="text-sm" />
                  AI 排序
                </Button>
              </span>
              <Button onClick={openCreateEvent}>+ 新建事件</Button>
              <Button type="primary" onClick={() => setTpCreateOpen(true)}>
                + 新建时间点
              </Button>
            </span>
          </>
        }
      />

      {/* 滚动区：状态/列表（G1：flex-1 min-h-0 overflow-y-auto 独立滚动——错误横幅/骨架/空态/
           列表/无匹配均替代列表位置，归滚动区；header 与筛选器在滚动区外保持固定） */}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {/* 错误横幅（时间点/事件列表请求失败 → 重试全部） */}
        {error !== null && (
          <ErrorBanner
            className="mb-3"
            message={
              error === CLIENT_NETWORK_ERROR
                ? "无法连接服务，请确认 ai-editor 服务已启动。"
                : "时间轴加载失败，请重试。"
            }
            onRetry={() => setReloadTick((t) => t + 1)}
          />
        )}

        {/* 加载骨架（行级 animate-pulse bg-muted，状态） */}
        {loading && (timepoints === null || items === null) && error === null && (
          <div className="space-y-2">
            {Array.from({ length: 4 }, (_, i) => (
              <div
                key={i}
                className="flex items-center gap-3 rounded-md border border-border px-3 py-2.5"
              >
                <div className={cn(skeletonClass, "h-4 w-4")} />
                <div className={cn(skeletonClass, "h-4 w-1/3")} />
                <div className={cn(skeletonClass, "h-3 w-20")} />
                <div className={cn(skeletonClass, "ml-auto h-6 w-6")} />
              </div>
            ))}
          </div>
        )}

        {/* 空态（G2 文案：先定义时间标签点，再挂载事件；状态） */}
        {!loading &&
          timepoints !== null &&
          items !== null &&
          timepoints.length === 0 &&
          items.length === 0 && (
            <EmptyState
              action={
                <Button type="primary" onClick={() => setTpCreateOpen(true)}>
                  + 新建时间点
                </Button>
              }
            >
              还没有时间点。先定义一个时间标签点（如「第二天黄昏」），再在其中挂载事件。
            </EmptyState>
          )}

        {/* 时间轴（G2 双实体：时间点组块 + 事件挂载 + 未挂载兜底区 + 双轨拖拽；
            数据编排在本页、渲染与拖拽协调在 components/timeline/；
            标签筛选无匹配 → 仅显示提示（不渲染空组列表））。
            ⚠ 条件**不含 !loading**：重拉（操作后 reloadTick+1）期间旧数据继续渲染——
            若卸载列表，滚动容器高度塌陷 → scrollTop 被 clamp 归零 → 操作后视觉焦点
            与操作点不一致（G3 交互优化）；loading 仅用于首次加载骨架（数据为 null 时） */}
        {timepoints !== null &&
          items !== null &&
          visible !== null &&
          !filterEmpty && (
            <TimelineView
              timepoints={timepoints}
              events={visible}
              allEvents={items}
              occursAtEdges={occursAtFailed ? [] : occursAtEdges}
              occursCount={occursCount}
              hasOccursData={hasOccursData}
              onMoveTimepoint={handleMoveTimepoint}
              onMoveEvent={handleMoveEvent}
              onMoveEventTo={handleMoveEventTo}
              onRenameTimepoint={handleRenameTimepoint}
              onAddEventAt={openCreateInTimepoint}
              onDetailTimepoint={(tp) => navigate(`/timepoints/${tp.id}`)}
              onDetail={(ev) => navigate(`/timeline/${ev.id}`)}
              onEditName={handleEditEventName}
              onDelete={(ev) => void handleDelete({ kind: "event", entity: ev })}
              onDeleteTimepoint={(tp) => void handleDelete({ kind: "timepoint", entity: tp })}
              onRelationCreated={() => setReloadTick((t) => t + 1)}
              highlightedTimepointId={newTimepointId}
            />
          )}

        {/* 筛选无匹配（标签 / 按名任一） */}
        {!loading && items !== null && items.length > 0 && visible !== null && filterEmpty && (
          <EmptyState padding="sm">
            {nameQuery.trim() !== ""
              ? `没有匹配「${nameQuery.trim()}」的事件`
              : `没有匹配「${activeTag}」的事件`}
          </EmptyState>
        )}
      </div>

      {/* 新建时间点对话框（G2：name = 时间标签文本 → POST /entity/timepoint） */}
      <Dialog open={tpCreateOpen} onOpenChange={(v) => !v && setTpCreateOpen(false)}>
        <DialogContent width="md">
          <DialogHeader>
            <DialogTitle>新建时间点</DialogTitle>
          </DialogHeader>
          <form
            id="create-timepoint-form"
            onSubmit={handleCreateTimepoint}
            className="flex flex-col gap-3"
          >
            <Field label="名称（必填，时间标签文本）" id="timepoint-create-name">
              <Input
                id="timepoint-create-name"
                value={tpName}
                onChange={(e) => setTpName(e.target.value)}
                placeholder="如：第二天黄昏"
                maxLength={MAX_ENTITY_NAME_CHARS}
                autoFocus
              />
            </Field>
            {tpError && <SaveError>{tpError}</SaveError>}
          </form>
          <DialogFooter>
            <Button onClick={() => setTpCreateOpen(false)} disabled={tpSubmitting}>
              取消
            </Button>
            <Button
              type="primary"
              htmlType="submit"
              form="create-timepoint-form"
              disabled={tpSubmitting}
            >
              创建
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 新建事件对话框（G2：移除 time_label 字段——时间标签由挂载表达；
          标题区分双入口：组尾挂载 vs 顶部不挂载） */}
      <Dialog open={createOpen} onOpenChange={(v) => !v && setCreateOpen(false)}>
        <DialogContent width="md">
          <DialogHeader>
            <DialogTitle>
              {createTimepointId !== null
                ? "在此时间点新建事件（自动挂载）"
                : "新建事件（不挂载，入未挂载区）"}
            </DialogTitle>
          </DialogHeader>
          <form id="create-event-form" onSubmit={handleCreate} className="flex flex-col gap-3">
            <Field label="名称（必填）" id="event-create-name">
              <Input
                id="event-create-name"
                value={createForm.name}
                onChange={(e) => setCreateForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="如：主角踏入宗门"
                maxLength={MAX_ENTITY_NAME_CHARS}
              />
            </Field>
            <Field label="描述" id="event-create-desc">
              <Input.TextArea
                id="event-create-desc"
                value={createForm.description}
                onChange={(e) => setCreateForm((f) => ({ ...f, description: e.target.value }))}
                rows={2}
                placeholder="事件发生了什么"
              />
            </Field>
            <Field label="标签" id="event-create-tags">
              <Input
                id="event-create-tags"
                value={createForm.tagsInput}
                onChange={(e) => setCreateForm((f) => ({ ...f, tagsInput: e.target.value }))}
                placeholder="如：主线，战争（逗号/回车分隔）"
              />
              {/* 标签输入建议（F8：点选即填，替换最后一段 + 追加逗号；无匹配不显示） */}
              <TagSuggest
                suggestions={createSuggestions}
                visible={createForm.tagsInput.trim() !== ""}
                onPick={pickCreateTag}
              />
            </Field>
            <Field label="关联大纲节点（选填，可空）" id="event-create-node">
              <OutlineNodeSelect
                id="event-create-node"
                value={createNodeId}
                onChange={setCreateNodeId}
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
              form="create-event-form"
              disabled={createSubmitting}
            >
              创建
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

/** 大纲节点选择器（新建事件锚点；选项来自 outline store 的树——同 HookPanel OutlineNodeSelect） */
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
