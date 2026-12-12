import { useEffect, useRef, useState } from "react";
import type { DragEvent, KeyboardEvent, MouseEvent, ReactNode, Ref } from "react";
import { Button, Input, Select, Switch } from "antd";
import {
  DeleteOutlined,
  DownOutlined,
  MinusSquareOutlined,
  PlusOutlined,
  PlusSquareOutlined,
  RightOutlined,
  SearchOutlined,
  UpOutlined,
} from "@ant-design/icons";
import { MAX_ENTITY_LIST_LIMIT, MAX_ENTITY_NAME_CHARS } from "@whispering233/ai-editor-shared";
import { RowContextMenu } from "./row-context-menu";
import { PanelHeader } from "@/components/ui/panel-header";
import { PanelToggleButton } from "@/components/ui/panel-toggle-button";
import { TagChip } from "@/components/ui/tag-chip";
import { DropIndicator } from "@/components/ui/drop-indicator";
import { EmptyState } from "@/components/ui/empty-state";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { useSettingDescVisible } from "@/hooks/use-setting-desc";
import { skeletonClass } from "@/lib/styles";
import { ErrorBanner } from "@/components/ui/error-banner";
import {
  ApiError,
  createEntity,
  createRelation,
  deleteEntity,
  listEntities,
  listRelations,
  moveSetting,
  updateEntity,
} from "../../lib/api";
import {
  buildSettingTree,
  canMoveSettingTo,
  expandableSettingNodeIds,
  filterSettingTree,
  findSettingNode,
  nodeTags,
  sortSettingChildren,
  type SettingSortMode,
  type SettingTreeNode,
} from "../../lib/setting-tree";
import { cn } from "../../lib/utils";
import { focusNewItem } from "../../lib/new-item-focus";
import { useSaveShortcut } from "../../lib/save-shortcut";
import {
  effectiveCollapsedIds,
  pruneSettingTreeCollapsed,
  readSettingTreeCollapsed,
  writeSettingTreeCollapsed,
} from "../../lib/setting-tree-collapse";
import { useProjectStore } from "../../stores/project";
import { useUiStore } from "../../stores/ui";
import { HIGHLIGHT_CLEAR_MS, SEARCH_DEBOUNCE_MS } from "../../lib/ui-timing";

const TREE_SETTING_LIMIT = MAX_ENTITY_LIST_LIMIT;

type SettingDragTarget =
  { kind: "row"; id: string; placement: "before" | "on" | "after" } | { kind: "root" } | null;

type CreatingState = { parentId: string | null } | null;

export function SettingRail({
  railRef,
  nodeId,
  reloadKey,
  onSelect,
  width,
  className,
  leading,
  detailCollapsed,
  onToggleDetail,
  onMutated,
}: {
  railRef?: Ref<HTMLElement>;
  nodeId: string | null;
  reloadKey: number;
  onSelect: (id: string | null) => void;
  width?: string;
  className?: string;
  leading?: ReactNode;
  detailCollapsed?: boolean;
  onToggleDetail?: () => void;
  onMutated?: () => void;
}) {
  const projectId = useProjectStore((s) => s.config?.id ?? null);
  const [roots, setRoots] = useState<SettingTreeNode[] | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [hasOrphanEdges, setHasOrphanEdges] = useState(false);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [tick, setTick] = useState(0);
  const [collapsedState, setCollapsedState] = useState<{
    projectId: string | null;
    ids: Set<string>;
  }>(() => ({ projectId, ids: new Set(readSettingTreeCollapsed(projectId)) }));
  if (collapsedState.projectId !== projectId) {
    setCollapsedState({ projectId, ids: new Set(readSettingTreeCollapsed(projectId)) });
  }
  const collapsedIds = collapsedState.ids;
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingValue, setEditingValue] = useState("");
  const [creatingAt, setCreatingAt] = useState<CreatingState>(null);
  const [createValue, setCreateValue] = useState("");
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const focusedNewSettingRef = useRef<string | null>(null);
  const [dragNodeId, setDragNodeId] = useState<string | null>(null);
  const [dragTarget, setDragTarget] = useState<SettingDragTarget>(null);
  const [busy, setBusy] = useState(false);
  const [qInput, setQInput] = useState("");
  const [q, setQ] = useState("");
  const [tagFilter, setTagFilter] = useState("");
  const [tagOptions, setTagOptions] = useState<string[]>([]);
  const [sortMode, setSortMode] = useState<SettingSortMode>("manual");
  const [showDescription, setShowDescription] = useSettingDescVisible();

  function reload() {
    setTick((t) => t + 1);
    onMutated?.();
  }

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setFailed(false);
    (async () => {
      try {
        const [settingRes, edgesRes] = await Promise.all([
          listEntities("setting", { limit: TREE_SETTING_LIMIT, sort: "name" }),
          listRelations({
            source_type: "setting",
            target_type: "setting",
            relation_type: "belongs_to",
            depth: 1,
          }),
        ]);
        if (cancelled) return;
        const edges = edgesRes.relations.map((r) => ({
          childId: r.sourceId,
          parentId: r.targetId,
        }));
        const tree = buildSettingTree(
          settingRes.items.map((s) => ({
            id: s.id,
            name: s.name,
            category: s.summary.category,
            summary: s.summary,
            parentId: s.parentId,
            createdAt: s.createdAt,
            ...(s.sortOrder !== undefined ? { sortOrder: s.sortOrder } : {}),
          })),
          edges,
        );
        setRoots(tree.roots);
        setHasOrphanEdges(tree.hasOrphanEdges);
        setTruncated(settingRes.total > TREE_SETTING_LIMIT);
        const tags = new Set<string>();
        for (const item of settingRes.items) {
          if (Array.isArray(item.summary.tags)) {
            for (const t of item.summary.tags) {
              if (typeof t === "string" && t !== "") tags.add(t);
            }
          }
        }
        setTagOptions(Array.from(tags).sort());
        setEditingId(null);
        setEditingValue("");
        setCreatingAt(null);
        setCreateValue("");
        setCollapsedState((prev) => {
          const pruned = pruneSettingTreeCollapsed(
            prev.ids,
            expandableSettingNodeIds(tree.roots),
          );
          return pruned.length === prev.ids.size
            ? prev
            : { projectId: prev.projectId, ids: new Set(pruned) };
        });
      } catch {
        if (!cancelled) setFailed(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [reloadKey, tick]);

  useEffect(() => {
    const t = setTimeout(() => setQ(qInput.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [qInput]);

  useEffect(() => {
    if (highlightedId === null) return;
    const t = setTimeout(() => setHighlightedId(null), HIGHLIGHT_CLEAR_MS);
    return () => clearTimeout(t);
  }, [highlightedId]);

  useEffect(() => {
    if (highlightedId === null || focusedNewSettingRef.current === highlightedId) return;
    const t = setTimeout(() => {
      if (focusNewItem(`[data-setting-id="${highlightedId}"]`)) {
        focusedNewSettingRef.current = highlightedId;
        if (nodeId !== highlightedId) onSelect(highlightedId);
      }
    }, 0);
    return () => clearTimeout(t);
  }, [highlightedId, roots, nodeId, onSelect]);

  function commitCollapsed(next: Iterable<string>) {
    const ids = new Set(pruneSettingTreeCollapsed(next, expandableSettingNodeIds(roots ?? [])));
    setCollapsedState((prev) => ({ projectId: prev.projectId, ids }));
  }

  useEffect(() => {
    writeSettingTreeCollapsed(collapsedState.projectId, [...collapsedState.ids]);
  }, [collapsedState]);

  function toggleCollapse(id: string) {
    const next = new Set(collapsedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    commitCollapsed(next);
  }

  function expand(id: string) {
    if (!collapsedIds.has(id)) return;
    const next = new Set(collapsedIds);
    next.delete(id);
    commitCollapsed(next);
  }

  function collapseAll() {
    if (roots === null) return;
    commitCollapsed(expandableSettingNodeIds(filterSettingTree(roots, q, tagFilter)));
  }

  function expandAll() {
    commitCollapsed([]);
  }

  function startEdit(node: SettingTreeNode) {
    cancelCreate();
    setEditingId(node.id);
    setEditingValue(node.name);
  }

  function cancelEdit() {
    setEditingId(null);
    setEditingValue("");
  }

  async function commitEdit(node: SettingTreeNode) {
    if (busy || editingId !== node.id) return;
    const name = editingValue.trim();
    if (name === "" || name === node.name) {
      cancelEdit();
      return;
    }
    setBusy(true);
    try {
      await updateEntity("setting", node.id, { name });
      useUiStore.getState().showToast("已保存");
      cancelEdit();
      reload();
    } catch (err) {
      if (err instanceof ApiError && err.code === "ENTITY_NOT_FOUND") {
        cancelEdit();
        useUiStore.getState().showToast("设定已不存在，列表已刷新", "error");
        reload();
        return false;
      }
      useUiStore
        .getState()
        .showToast(
          err instanceof ApiError ? `保存失败：${err.message}` : "保存失败，请重试",
          "error",
        );
      return false;
    } finally {
      setBusy(false);
    }
  }

  useSaveShortcut(() => {
    const node = editingId !== null ? findSettingNode(roots ?? [], editingId) : null;
    if (node) return commitEdit(node);
  }, editingId !== null);

  function handleEditKeyDown(node: SettingTreeNode) {
    return (e: KeyboardEvent<HTMLInputElement>) => {
      if (e.key === "Enter") {
        e.preventDefault();
        void commitEdit(node);
      } else if (e.key === "Escape") {
        cancelEdit();
      }
    };
  }

  function startCreate(parentId: string | null) {
    cancelEdit();
    setCreatingAt({ parentId });
    setCreateValue("");
    if (parentId !== null) expand(parentId);
  }

  function cancelCreate() {
    setCreatingAt(null);
    setCreateValue("");
  }

  async function commitCreate() {
    if (creatingAt === null) return;
    const name = createValue.trim();
    const { parentId } = creatingAt;
    if (!name) {
      cancelCreate();
      return;
    }
    cancelCreate();
    try {
      const res = await createEntity("setting", { name });
      if (parentId !== null) {
        try {
          await createRelation({
            source_type: "setting",
            source_id: res.id,
            target_type: "setting",
            target_id: parentId,
            relation_type: "belongs_to",
          });
        } catch {
          useUiStore
            .getState()
            .showToast(`已创建《${name}》，但上级设定关联失败，可进详情页重新设置`, "error");
          reload();
          return;
        }
      }
      useUiStore.getState().showToast(`已创建设定《${name}》`);
      if (parentId !== null) expand(parentId);
      setHighlightedId(res.id);
      reload();
    } catch (err) {
      useUiStore
        .getState()
        .showToast(err instanceof ApiError ? err.message : "创建失败，请重试", "error");
    }
  }

  function handleCreateKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") {
      e.preventDefault();
      void commitCreate();
    } else if (e.key === "Escape") {
      cancelCreate();
    }
  }

  function selectNode(id: string) {
    cancelEdit();
    cancelCreate();
    if (nodeId !== id) onSelect(id);
  }

  function handleRowClick(e: MouseEvent<HTMLDivElement>, node: SettingTreeNode) {
    if ((e.target as HTMLElement).closest("button, input, a")) {
      e.stopPropagation();
      return;
    }
    e.stopPropagation();
    if (dragNodeId !== null) return;
    selectNode(node.id);
  }

  function handleRowKeyDown(e: KeyboardEvent<HTMLDivElement>, node: SettingTreeNode) {
    if (e.key !== "Enter") return;
    if (e.target !== e.currentTarget) return;
    if (editingId !== null || creatingAt !== null || dragNodeId !== null || busy) return;
    if (nodeId !== node.id) return;
    e.preventDefault();
    startCreate(node.id);
  }

  function handleDragStart(e: DragEvent, node: SettingTreeNode) {
    if (filterActive) return;
    e.dataTransfer.setData("text/plain", node.id);
    e.dataTransfer.effectAllowed = "move";
    setDragNodeId(node.id);
    setDragTarget(null);
  }

  function clearDrag() {
    setDragNodeId(null);
    setDragTarget(null);
  }

  function handleRowDragOver(e: DragEvent, node: SettingTreeNode) {
    e.stopPropagation();
    const dragNode = dragNodeId ? findSettingNode(roots ?? [], dragNodeId) : null;
    if (!dragNode || dragNode.id === node.id) return;
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const ratio = (e.clientY - rect.top) / Math.max(1, rect.height);
    const placement: "before" | "on" | "after" =
      sortMode === "manual" && ratio < 1 / 3
        ? "before"
        : sortMode === "manual" && ratio > 2 / 3
          ? "after"
          : "on";
    const targetParentId = placement === "on" ? node.id : (node.parentId ?? null);
    if (!canMoveSettingTo(dragNode, targetParentId, roots ?? [])) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    setDragTarget((prev) =>
      prev?.kind === "row" && prev.id === node.id && prev.placement === placement
        ? prev
        : { kind: "row", id: node.id, placement },
    );
  }

  function handleRowDragLeave(e: DragEvent, node: SettingTreeNode) {
    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
      setDragTarget((prev) => (prev?.kind === "row" && prev.id === node.id ? null : prev));
    }
  }

  async function handleRowDrop(e: DragEvent, node: SettingTreeNode) {
    e.stopPropagation();
    e.preventDefault();
    const target = dragTarget;
    if (target?.kind !== "row" || target.id !== node.id) return;
    await executeDrop(target);
  }

  function handleRootDragOver(e: DragEvent) {
    const dragNode = dragNodeId ? findSettingNode(roots ?? [], dragNodeId) : null;
    if (!dragNode) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    setDragTarget((prev) => (prev?.kind === "root" ? prev : { kind: "root" }));
  }

  function handleRootDragLeave(e: DragEvent) {
    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
      setDragTarget((prev) => (prev?.kind === "root" ? null : prev));
    }
  }

  async function handleRootDrop(e: DragEvent) {
    e.preventDefault();
    await executeDrop({ kind: "root" });
  }

  function siblingsOf(node: SettingTreeNode): SettingTreeNode[] {
    const parentNode =
      node.parentId !== undefined ? findSettingNode(roots ?? [], node.parentId) : null;
    return sortSettingChildren(parentNode ? parentNode.children : (roots ?? []), "manual");
  }

  async function executeDrop(
    target: Extract<SettingDragTarget, { kind: "row" }> | { kind: "root" },
  ) {
    if (dragNodeId === null || busy) return;
    const dragNode = findSettingNode(roots ?? [], dragNodeId);
    if (!dragNode) return;
    setBusy(true);
    try {
      if (target.kind === "root") {
        if (dragNode.parentId === undefined) {
          clearDrag();
          return;
        }
        await moveSetting(dragNode.id, { parentId: null });
        useUiStore.getState().showToast("已移至顶层（无上级）");
      } else if (target.placement === "on") {
        if (dragNode.parentId === target.id) {
          clearDrag();
          return;
        }
        await moveSetting(dragNode.id, { parentId: target.id });
        useUiStore.getState().showToast("已调整层级");
      } else {
        const targetNode = findSettingNode(roots ?? [], target.id);
        if (!targetNode) return;
        const siblings = siblingsOf(targetNode);
        const targetIdx = siblings.findIndex((s) => s.id === target.id);
        const dragIdx = siblings.findIndex((s) => s.id === dragNode.id);
        const targetPost =
          dragIdx < 0 ? targetIdx : targetIdx > dragIdx ? targetIdx - 1 : targetIdx;
        const order = target.placement === "before" ? targetPost : targetPost + 1;
        if (dragIdx >= 0 && order === dragIdx) {
          clearDrag();
          return;
        }
        await moveSetting(dragNode.id, { parentId: targetNode.parentId ?? null, order });
        useUiStore.getState().showToast("已调整顺序");
      }
      reload();
    } catch (err) {
      useUiStore
        .getState()
        .showToast(
          err instanceof ApiError ? `调整失败：${err.message}` : "调整失败，请重试",
          "error",
        );
    } finally {
      setBusy(false);
      clearDrag();
    }
  }

  async function moveSiblingByArrow(node: SettingTreeNode, delta: -1 | 1) {
    if (busy) return;
    const siblings = siblingsOf(node);
    const idx = siblings.findIndex((s) => s.id === node.id);
    const target = idx + delta;
    if (idx < 0 || target < 0 || target >= siblings.length) return;
    setBusy(true);
    try {
      await moveSetting(node.id, { parentId: node.parentId ?? null, order: target });
      useUiStore.getState().showToast("已调整顺序");
      reload();
    } catch (err) {
      useUiStore
        .getState()
        .showToast(
          err instanceof ApiError ? `调整失败：${err.message}` : "调整失败，请重试",
          "error",
        );
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(node: SettingTreeNode) {
    try {
      const res = await deleteEntity("setting", node.id);
      const parts: string[] = [];
      if (res.cascaded.relations > 0) parts.push(`${res.cascaded.relations} 条关联`);
      if (res.cascaded.deltas > 0) parts.push(`${res.cascaded.deltas} 条变更记录`);
      useUiStore
        .getState()
        .showToast(
          `已移入回收站，可随时还原${parts.length > 0 ? `（含 ${parts.join("、")}）` : ""}`,
        );
      if (nodeId === node.id) onSelect(null);
      reload();
    } catch (err) {
      useUiStore
        .getState()
        .showToast(err instanceof ApiError ? err.message : "删除失败，请重试", "error");
    }
  }

  const filterActive = q !== "" || tagFilter !== "";
  const effectiveCollapsed = effectiveCollapsedIds(collapsedIds, filterActive);

  function inlineInput(
    value: string,
    onChange: (v: string) => void,
    onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => void,
    onBlur: () => void,
    placeholder: string,
  ) {
    return (
      <Input
        size="small"
        className="min-w-0 flex-1"
        autoComplete="off"
        autoFocus
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        onBlur={onBlur}
        maxLength={MAX_ENTITY_NAME_CHARS}
        placeholder={placeholder}
      />
    );
  }

  function renderNodes(nodes: SettingTreeNode[], depth: number): ReactNode {
    const ordered = sortSettingChildren(nodes, sortMode);
    return ordered.map((node) => {
      const hasChildren = node.children.length > 0;
      const isCollapsed = effectiveCollapsed.has(node.id);
      const editing = editingId === node.id;
      const selected = nodeId === node.id;
      const creatingHere = creatingAt?.parentId === node.id;
      const isDragging = dragNodeId === node.id;
      const isDragTarget =
        dragTarget?.kind === "row" && dragTarget.id === node.id && dragTarget.placement === "on";
      const isDragBefore =
        dragTarget?.kind === "row" &&
        dragTarget.id === node.id &&
        dragTarget.placement === "before";
      const isDragAfter =
        dragTarget?.kind === "row" && dragTarget.id === node.id && dragTarget.placement === "after";
      const highlighted = highlightedId === node.id;
      const tags = nodeTags(node);
      const siblingIdx = ordered.findIndex((s) => s.id === node.id);
      const canUp = sortMode === "manual" && siblingIdx > 0;
      const canDown = sortMode === "manual" && siblingIdx >= 0 && siblingIdx < ordered.length - 1;
      const rowProps = {
        "data-setting-id": node.id,
        draggable: !filterActive && !editing && !isDragging && !busy,
        tabIndex: -1,
        onDragStart: (e: DragEvent) => handleDragStart(e, node),
        onDragEnd: clearDrag,
        onDragOver: (e: DragEvent) => handleRowDragOver(e, node),
        onDragLeave: (e: DragEvent) => handleRowDragLeave(e, node),
        onDrop: (e: DragEvent) => void handleRowDrop(e, node),
        onClick: (e: MouseEvent<HTMLDivElement>) => handleRowClick(e, node),
        onKeyDown: (e: KeyboardEvent<HTMLDivElement>) => handleRowKeyDown(e, node),
        "aria-current": selected ? ("page" as const) : undefined,
        className: cn(
          "group relative flex flex-col rounded-md py-1 pr-1 transition-colors hover:bg-muted/60",
          (highlighted || isDragTarget) && "bg-primary/10 ring-1 ring-primary/30 ring-inset",
          isDragging && "opacity-50",
          selected && "bg-accent",
        ),
        style: { paddingLeft: `${depth * 16 + 8}px` },
        title:
          sortMode === "manual"
            ? "拖到行中段 = 成为其子级；拖到行间插入线 = 同级重排；拖到空白区 = 移为顶层"
            : "拖到行上 = 成为其子级；拖到空白区 = 移为顶层",
      };
      const rowDescription =
        typeof node.summary?.description === "string" && node.summary.description !== ""
          ? node.summary.description
          : null;
      const rowChildren = (
        <>
          {isDragBefore && <DropIndicator position="top" />}
          {isDragAfter && <DropIndicator position="bottom" />}
          <div className="flex min-w-0 items-center gap-1.5">
            {hasChildren && filterActive ? (
              <span className="-ml-1 w-6 shrink-0" aria-hidden="true" />
            ) : hasChildren ? (
              <Button
                color="default" variant="text"
                size="small"
                className="-ml-1"
                aria-label={isCollapsed ? "展开" : "折叠"}
                onClick={() => toggleCollapse(node.id)}
                icon={
                  <RightOutlined
                    className={cn("text-sm transition-transform", !isCollapsed && "rotate-90")}
                  />
                }
              />
            ) : (
              <span className="-ml-1 w-6 shrink-0" aria-hidden="true" />
            )}
            {editing ? (
              inlineInput(
                editingValue,
                setEditingValue,
                handleEditKeyDown(node),
                () => void commitEdit(node),
                "设定名称",
              )
            ) : (
              <span
                className="min-w-0 cursor-text truncate text-sm text-foreground hover:underline"
                title="点击编辑名称"
                onClick={(e) => {
                  e.stopPropagation();
                  startEdit(node);
                }}
              >
                {node.name}
              </span>
            )}
            {hasChildren && (
              <span className="shrink-0 text-xs text-muted-foreground/70">
                {node.children.length} 个子设定
              </span>
            )}
            <span className="ml-auto flex shrink-0 items-center gap-1.5">
              {tags.length > 0 && (
                <span className="flex shrink-0 items-center gap-0.5">
                  {tags.map((t) => (
                    <TagChip key={t}>{t}</TagChip>
                  ))}
                </span>
              )}
              {sortMode === "manual" && (
                <span className="flex shrink-0 items-center opacity-0 transition-opacity group-hover:opacity-100">
                  <Button
                    color="default" variant="text"
                    size="small"
                    disabled={!canUp || busy}
                    title="上移"
                    aria-label={`上移「${node.name}」`}
                    onClick={(e) => {
                      e.stopPropagation();
                      void moveSiblingByArrow(node, -1);
                    }}
                    icon={<UpOutlined className="text-sm" />}
                  />
                  <Button
                    color="default" variant="text"
                    size="small"
                    disabled={!canDown || busy}
                    title="下移"
                    aria-label={`下移「${node.name}」`}
                    onClick={(e) => {
                      e.stopPropagation();
                      void moveSiblingByArrow(node, 1);
                    }}
                    icon={<DownOutlined className="text-sm" />}
                  />
                </span>
              )}
              <Button
                color="default" variant="text"
                size="small"
                title="新建子设定"
                aria-label={`在「${node.name}」下新建子设定`}
                onClick={(e) => {
                  e.stopPropagation();
                  startCreate(node.id);
                }}
                icon={<PlusOutlined className="text-sm" />}
              />
              <Button
                color="default" variant="text"
                size="small"
                title="移入回收站"
                aria-label={`移入回收站「${node.name}」`}
                onClick={(e) => {
                  e.stopPropagation();
                  void handleDelete(node);
                }}
                icon={<DeleteOutlined className="text-sm" />}
              />
            </span>
          </div>
          {showDescription && rowDescription !== null && (
            <div className="flex min-w-0 gap-1.5">
              <span className="-ml-1 w-6 shrink-0" aria-hidden="true" />
              <span className="min-w-0 truncate text-xs text-muted-foreground" title={rowDescription}>
                {rowDescription}
              </span>
            </div>
          )}
        </>
      );
      return (
        <li key={node.id}>
          {editing ? (
            <div {...rowProps}>{rowChildren}</div>
          ) : (
            <RowContextMenu
              focus={{ focus_entity_type: "setting", focus_entity_id: node.id }}
              source={{ type: "setting", id: node.id, name: node.name }}
              onCreated={reload}
              trigger={<div {...rowProps} />}
            >
              {rowChildren}
            </RowContextMenu>
          )}
          {hasChildren && !isCollapsed && <ul>{renderNodes(node.children, depth + 1)}</ul>}
          {creatingHere && (
            <div
              className="flex items-center gap-1.5 py-1"
              style={{ paddingLeft: `${(depth + 1) * 16 + 8}px` }}
            >
              <span className="-ml-1 w-6 shrink-0" />
              {inlineInput(
                createValue,
                setCreateValue,
                handleCreateKeyDown,
                cancelCreate,
                "新设定名称，Enter 创建",
              )}
            </div>
          )}
        </li>
      );
    });
  }

  const visibleRoots = roots === null ? [] : filterSettingTree(roots, q, tagFilter);
  const canToggle = visibleRoots.length > 0;

  function toggleAllCollapse() {
    if (collapsedIds.size > 0) expandAll();
    else collapseAll();
  }

  let rows: ReactNode;
  if (failed && roots === null) {
    rows = (
      <div className="flex items-center justify-center gap-3 rounded-md border border-border px-3 py-6 text-sm text-muted-foreground">
        设定加载失败
        <Button onClick={() => setTick((t) => t + 1)}>重试</Button>
      </div>
    );
  } else if (loading && roots === null) {
    rows = (
      <div className="flex flex-col gap-1">
        {Array.from({ length: 6 }, (_, i) => (
          <div
            key={i}
            className={cn(skeletonClass, "h-7")}
            style={{ marginLeft: `${(i % 3) * 16}px` }}
          />
        ))}
      </div>
    );
  } else if (roots === null) {
    rows = (
      <ErrorBanner message="设定加载失败" onRetry={() => setTick((t) => t + 1)} />
    );
  } else {
    rows = (
      <>
        {failed && (
          <ErrorBanner
            className="mb-2"
            message="设定刷新失败，当前显示的是上次数据"
            onRetry={() => setTick((t) => t + 1)}
          />
        )}

        {creatingAt?.parentId === null && (
          <div className="mb-1 flex items-center gap-1.5 rounded-md py-1">
            <span className="-ml-1 w-6 shrink-0" />
            {inlineInput(
              createValue,
              setCreateValue,
              handleCreateKeyDown,
              cancelCreate,
              "新设定名称，Enter 创建",
            )}
          </div>
        )}

        {visibleRoots.length === 0 ? (
          <EmptyState
            padding="sm"
            className="mt-1"
            action={
              filterActive ? (
                <Button
                  onClick={() => {
                    setQInput("");
                    setQ("");
                    setTagFilter("");
                  }}
                >
                  清空筛选
                </Button>
              ) : (
                <Button type="primary" onClick={() => startCreate(null)}>
                  + 新建设定
                </Button>
              )
            }
          >
            {filterActive
              ? q
                ? `没有匹配「${q}」的设定`
                : `没有带「${tagFilter}」标签的设定`
              : "还没有设定，新建一个"}
          </EmptyState>
        ) : (
          <ul>{renderNodes(visibleRoots, 0)}</ul>
        )}

        {(truncated || hasOrphanEdges) && (
          <p className="mt-3 text-xs text-muted-foreground">
            {truncated
              ? `设定数量超过 ${TREE_SETTING_LIMIT}，仅展示前 ${TREE_SETTING_LIMIT} 个设定；`
              : ""}
            {hasOrphanEdges ? "部分设定的上级未在展示范围内，已作为独立节点展示。" : ""}
          </p>
        )}
      </>
    );
  }

  return (
    <aside
      ref={railRef}
      aria-label="设定树"
      style={width === undefined ? undefined : { width }}
      className={cn("flex min-h-0 shrink-0 flex-col border-r border-border", className)}
    >
      <PanelHeader
        title="设定"
        leading={leading}
        className="mb-0"
        insetClassName={leading !== undefined || onToggleDetail !== undefined ? "px-6" : undefined}
        actions={
          <>
            <Button
              color="default"
              variant="text"
              size="small"
              title={collapsedIds.size > 0 ? "全部展开" : "全部折叠"}
              aria-label={collapsedIds.size > 0 ? "全部展开" : "全部折叠"}
              disabled={!canToggle}
              onClick={toggleAllCollapse}
              icon={
                collapsedIds.size > 0 ? (
                  <PlusSquareOutlined className="text-sm" />
                ) : (
                  <MinusSquareOutlined className="text-sm" />
                )
              }
            />
            <Button
              color="default"
              variant="text"
              size="small"
              title="新建设定"
              aria-label="新建设定"
              onClick={() => startCreate(null)}
              icon={<PlusOutlined className="text-sm" />}
            />
            {onToggleDetail && (
              <PanelToggleButton
                side="right"
                collapsed={detailCollapsed ?? false}
                label="右侧详情"
                onToggle={onToggleDetail}
              />
            )}
          </>
        }
      />

      <div className="flex shrink-0 flex-wrap items-center gap-2 px-3 py-2">
        <div className="min-w-40 flex-1">
          <Input
            size="small"
            prefix={<SearchOutlined />}
            allowClear
            value={qInput}
            onChange={(e) => setQInput(e.target.value)}
            placeholder="搜索设定名称…"
          />
        </div>
        <span className="flex items-center gap-1 text-xs text-muted-foreground">
          标签
          <SearchableSelect
            value={tagFilter}
            options={tagOptions.map((t) => ({ value: t, label: t }))}
            onChange={setTagFilter}
            placeholder="全部"
            ariaLabel="标签筛选"
          />
        </span>
        <span className="flex items-center gap-1 text-xs text-muted-foreground">
          排序
          <Select
            size="small"
            className="min-w-24"
            value={sortMode}
            onChange={(value) => setSortMode(value as SettingSortMode)}
            aria-label="排序方式"
            options={[
              { value: "name", label: "名称" },
              { value: "created", label: "创建时间" },
              { value: "manual", label: "手动排序" },
            ]}
          />
        </span>
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Switch
            size="small"
            checked={showDescription}
            onChange={setShowDescription}
            aria-label="显示设定描述"
          />
          描述
        </span>
      </div>

      <div
        className={cn(
          "min-h-0 flex-1 overflow-y-auto p-2",
          dragTarget?.kind === "root" && "ring-1 ring-primary/30 ring-inset",
        )}
        onClick={(e) => {
          if ((e.target as HTMLElement).closest("button, input, a")) return;
          if (dragNodeId !== null) return;
          if (nodeId === null) return;
          onSelect(null);
        }}
        onDragOver={handleRootDragOver}
        onDragLeave={handleRootDragLeave}
        onDrop={(e) => void handleRootDrop(e)}
      >
        {rows}
      </div>
    </aside>
  );
}
