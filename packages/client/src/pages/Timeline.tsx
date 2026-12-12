import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Button, Input } from "antd";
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
import { OutlineNodeSelect } from "../components/entity/outline-node-select";
import { navigate } from "../hooks/use-route";
import { useDataRefresh } from "../hooks/use-data-refresh";
import { useProjectStore } from "../stores/project";
import { useChatStore } from "../stores/chat";
import { useUiStore } from "../stores/ui";
import { SaveError } from "@/components/ui/save-error";
import { HIGHLIGHT_CLEAR_MS } from "../lib/ui-timing";

interface EventForm {
  name: string;
  description: string;
  tagsInput: string;
}

const EMPTY_FORM: EventForm = { name: "", description: "", tagsInput: "" };

type DeleteTarget =
  { kind: "event"; entity: EntitySummary } | { kind: "timepoint"; entity: EntitySummary };

export default function Timeline() {
  const [timepoints, setTimepoints] = useState<EntitySummary[] | null>(null);
  const [items, setItems] = useState<EntitySummary[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  useDataRefresh(() => setReloadTick((t) => t + 1));
  const [occursAtEdges, setOccursAtEdges] = useState<RelationSummaryItem[]>([]);
  const [occursAtFailed, setOccursAtFailed] = useState(false);
  const [occursEdges, setOccursEdges] = useState<RelationSummaryItem[]>([]);
  const [occursEdgesFailed, setOccursEdgesFailed] = useState(false);

  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [nameQuery, setNameQuery] = useState("");

  const [tagPool, setTagPool] = useState<string[]>([]);

  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState<EventForm>(EMPTY_FORM);
  const [createTimepointId, setCreateTimepointId] = useState<string | null>(null);
  const [createNodeId, setCreateNodeId] = useState("");
  const [createError, setCreateError] = useState<string | null>(null);
  const [createSubmitting, setCreateSubmitting] = useState(false);

  const [tpCreateOpen, setTpCreateOpen] = useState(false);
  const [tpName, setTpName] = useState("");
  const [tpError, setTpError] = useState<string | null>(null);
  const [tpSubmitting, setTpSubmitting] = useState(false);
  const [newTimepointId, setNewTimepointId] = useState<string | null>(null);
  const focusedNewTimepointRef = useRef<string | null>(null);

  useEffect(() => {
    if (newTimepointId === null || focusedNewTimepointRef.current === newTimepointId) return;
    const t = setTimeout(() => {
      if (focusNewItem(`[data-timepoint-id="${newTimepointId}"]`))
        focusedNewTimepointRef.current = newTimepointId;
    }, 0);
    return () => clearTimeout(t);
  }, [newTimepointId, timepoints]);

  useEffect(() => {
    if (newTimepointId === null) return;
    const t = setTimeout(() => setNewTimepointId(null), HIGHLIGHT_CLEAR_MS);
    return () => clearTimeout(t);
  }, [newTimepointId]);

  const config = useProjectStore((s) => s.config);
  const outline = useProjectStore((s) => s.outline);
  const nodeOptions = flattenTree(outline?.children ?? []);
  const sendMessage = useChatStore((s) => s.sendMessage);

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
            setTagPool(collectEventTags(res.items));
            if (res.items.length >= res.limit) {
              void listEntities("event", { limit: MAX_ENTITY_LIST_LIMIT })
                .then((full) => {
                  if (!cancelled) setTagPool(collectEventTags(full.items));
                })
                .catch(() => {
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

  useEffect(() => {
    if (useProjectStore.getState().outline === null && useProjectStore.getState().config !== null) {
      void useProjectStore.getState().loadOutline();
    }
  }, []);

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
      setNewTimepointId(res.id);
      setReloadTick((t) => t + 1);
    } catch (err) {
      setTpError(err instanceof ApiError ? err.message : "创建失败，请重试");
    } finally {
      setTpSubmitting(false);
    }
  }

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
      throw err;
    }
  }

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
      throw err;
    }
  }

  function openCreateInTimepoint(timepointId: string) {
    setCreateForm(EMPTY_FORM);
    setCreateNodeId("");
    setCreateError(null);
    setCreateTimepointId(timepointId);
    setCreateOpen(true);
  }

  function openCreateEvent() {
    setCreateForm(EMPTY_FORM);
    setCreateNodeId("");
    setCreateError(null);
    setCreateTimepointId(null);
    setCreateOpen(true);
  }

  function handleAiSort() {
    if (config === null) return;
    sendMessage(
      "请按时间标签的语义先后顺序对时间轴时间点排序，并使用 propose_reorder_timepoints 工具生成排序提案。",
    );
  }

  const tagOptions = items === null ? [] : collectEventTags(items);
  const visible =
    items === null
      ? null
      : filterEventsByName(filterEventsByTag(items, activeTag), nameQuery);
  const filterEmpty = visible !== null && visible.length === 0 && (activeTag !== null || nameQuery.trim() !== "");
  const occursCount = (id: string): number =>
    occursEdgesFailed ? 0 : occursEdges.filter((r) => r.sourceId === id).length;
  const hasOccursData = !occursEdgesFailed;
  const createSuggestions = suggestTags(createForm.tagsInput, tagPool);

  function pickCreateTag(tag: string) {
    setCreateForm((f) => ({ ...f, tagsInput: applyTagSuggestion(f.tagsInput, tag) }));
  }

  return (
    <section className="flex h-full min-h-0 flex-col">
      <PageHeader
        title="时间轴"
        controls={
          <>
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

      <div className="min-h-0 flex-1 overflow-y-auto">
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

        {!loading && items !== null && items.length > 0 && visible !== null && filterEmpty && (
          <EmptyState padding="sm">
            {nameQuery.trim() !== ""
              ? `没有匹配「${nameQuery.trim()}」的事件`
              : `没有匹配「${activeTag}」的事件`}
          </EmptyState>
        )}
      </div>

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
