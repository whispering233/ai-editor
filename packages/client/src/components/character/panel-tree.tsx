import { useEffect, useMemo, useState } from "react";
import type { DragEvent, KeyboardEvent } from "react";
import { Button, Input, Select } from "antd";
import {
  DeleteOutlined,
  EditOutlined,
  ExclamationCircleOutlined,
  InsertRowBelowOutlined,
  PlusOutlined,
  RightOutlined,
} from "@ant-design/icons";
import type { AbilityPanelNode, EntitySummary } from "@whispering233/ai-editor-shared";
import {
  MAX_ENTITY_LIST_LIMIT,
  cloneAbilityPanel,
  isAbilityBranch,
  parseAbilityPanel,
} from "@whispering233/ai-editor-shared";
import { getEntityDetail, listEntities } from "../../lib/api";
import {
  PANEL_TEMPLATES,
  insertPanelNode,
  movePanelNode,
  panelPathKey,
  panelWarningMap,
  planPanelRowDrop,
  removePanelNode,
  renamePanelNode,
  setPanelLeafValue,
  type PanelIndexPath,
} from "../../lib/panel-tree";
import { ConfirmDialog } from "../outline/dialogs";
import { DropIndicator } from "../ui/drop-indicator";
import { FieldError } from "../ui/field-error";
import { cn } from "../../lib/utils";
import { useUiStore } from "../../stores/ui";
function valueText(value: string | number | undefined): string {
  return value === undefined ? "" : String(value);
}

type PanelDragTarget =
  | { path: string; placement: "before" | "on" | "after"; reject?: boolean }
  | null;

const LEAF_HAS_VALUE_HINT = "该字段已有值，先清空值再添加子级";

function parsePathKey(key: string): PanelIndexPath {
  return key === "" ? [] : key.split(".").map((s) => Number(s));
}

interface PendingReplace {
  label: string;
  panel: AbilityPanelNode[];
}

export function PanelTree({
  panel,
  onChange,
  readOnly = false,
  selfId,
}: {
  panel: unknown;
  onChange?: (next: AbilityPanelNode[]) => void;
  readOnly?: boolean;
  selfId?: string;
}) {
  const nodes = useMemo(() => parseAbilityPanel(panel), [panel]);
  const warnings = useMemo(() => panelWarningMap(nodes), [nodes]);

  const [collapsed, setCollapsed] = useState<readonly string[]>([]);
  const [editing, setEditing] = useState<{ path: string; draft: string } | null>(null);
  const [dragPath, setDragPath] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<PanelDragTarget>(null);
  const [pendingDelete, setPendingDelete] = useState<{ path: PanelIndexPath; name: string } | null>(
    null,
  );
  const [pendingReplace, setPendingReplace] = useState<PendingReplace | null>(null);
  const [copyCandidates, setCopyCandidates] = useState<EntitySummary[] | null>(null);
  const [copyLoading, setCopyLoading] = useState(false);

  useEffect(() => {
    setCollapsed([]);
    setEditing(null);
    setDropTarget(null);
  }, [selfId]);

  if (readOnly) {
    return (
      <div className="mt-4 border-t border-border pt-3">
        <p className="mb-2 text-sm font-medium text-foreground">能力面板</p>
        {nodes.length === 0 ? (
          <p className="text-xs text-muted-foreground">暂无面板字段</p>
        ) : (
          <PanelReadOnlyRows nodes={nodes} depth={0} />
        )}
      </div>
    );
  }

  function commit(next: AbilityPanelNode[] | null): void {
    if (next === null) return;
    if (next === nodes) return;
    onChange?.(next);
  }

  function toggleCollapsed(key: string): void {
    setCollapsed((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  }

  function addNode(parentPath: PanelIndexPath, index: number, defaultName: string): void {
    const next = insertPanelNode(nodes, parentPath, index, defaultName);
    if (next === null) return;
    commit(next);
    const insertedPath = [...parentPath, index];
    setCollapsed((prev) => prev.filter((k) => k !== panelPathKey(parentPath)));
    setEditing({ path: panelPathKey(insertedPath), draft: defaultName });
  }

  function addChild(path: PanelIndexPath, node: AbilityPanelNode): void {
    if (isAbilityBranch(node)) {
      addNode(path, node.children?.length ?? 0, "新字段");
      return;
    }
    if (node.value !== undefined) {
      useUiStore.getState().showToast(LEAF_HAS_VALUE_HINT, "error");
      return;
    }
    addNode(path, 0, "新字段");
  }

  function commitRename(): void {
    if (editing === null) return;
    const path = parsePathKey(editing.path);
    const next = renamePanelNode(nodes, path, editing.draft);
    setEditing(null);
    commit(next);
  }

  function handleDelete(path: PanelIndexPath, node: AbilityPanelNode): void {
    if (isAbilityBranch(node)) {
      setPendingDelete({ path, name: node.name });
      return;
    }
    commit(removePanelNode(nodes, path));
  }

  function handleDragStart(e: DragEvent, key: string): void {
    e.dataTransfer.setData("text/plain", key);
    e.dataTransfer.effectAllowed = "move";
    setDragPath(key);
  }

  function rowPlacement(e: DragEvent): "before" | "on" | "after" {
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = (e.clientY - rect.top) / rect.height;
    if (ratio < 0.25) return "before";
    if (ratio > 0.75) return "after";
    return "on";
  }

  function rowDropPlan(key: string, placement: "before" | "on" | "after") {
    if (dragPath === null) return null;
    return planPanelRowDrop(nodes, parsePathKey(dragPath), parsePathKey(key), placement);
  }

  function handleRowDragOver(e: DragEvent, key: string): void {
    if (dragPath === null) return;
    e.stopPropagation();
    const placement = rowPlacement(e);
    const plan = rowDropPlan(key, placement);
    if (plan === null) {
      setDropTarget(null);
      return;
    }
    e.preventDefault();
    if (plan.kind === "reject-value-leaf") {
      setDropTarget({ path: key, placement, reject: true });
      return;
    }
    e.dataTransfer.dropEffect = "move";
    setDropTarget({ path: key, placement });
  }

  function handleDrop(e: DragEvent): void {
    e.preventDefault();
    e.stopPropagation();
    const target = dropTarget;
    setDragPath(null);
    setDropTarget(null);
    if (dragPath === null || target === null) return;
    const from = parsePathKey(dragPath);
    const plan = planPanelRowDrop(nodes, from, parsePathKey(target.path), target.placement);
    if (plan === null) return;
    if (plan.kind === "reject-value-leaf") {
      useUiStore.getState().showToast(LEAF_HAS_VALUE_HINT, "error");
      return;
    }
    commit(movePanelNode(nodes, from, { parent: plan.parent, index: plan.index }));
  }

  function handleRootDrop(e: DragEvent): void {
    e.preventDefault();
    if (dragPath === null) return;
    const from = parsePathKey(dragPath);
    setDragPath(null);
    setDropTarget(null);
    commit(movePanelNode(nodes, from, { parent: [], index: nodes.length }));
  }

  function applyTemplate(templateId: string, label: string): void {
    const template = PANEL_TEMPLATES.find((t) => t.id === templateId);
    if (template === undefined) return;
    setPendingReplace({ label, panel: cloneAbilityPanel(template.panel) });
  }

  async function loadCopyCandidates(): Promise<void> {
    if (copyCandidates !== null || copyLoading) return;
    setCopyLoading(true);
    try {
      const res = await listEntities("character", { limit: MAX_ENTITY_LIST_LIMIT });
      setCopyCandidates(res.items.filter((it) => it.id !== selfId));
    } catch {
      useUiStore.getState().showToast("无法读取角色列表，请重试", "error");
      setCopyCandidates([]);
    } finally {
      setCopyLoading(false);
    }
  }

  async function copyFromCharacter(sourceId: string): Promise<void> {
    try {
      const detail = await getEntityDetail("character", sourceId);
      setPendingReplace({
        label: `从「${detail.name}」复制结构`,
        panel: cloneAbilityPanel(detail.data.ability_panel),
      });
    } catch {
      useUiStore.getState().showToast("无法读取该角色的能力面板", "error");
    }
  }

  const isEmpty = nodes.length === 0;

  return (
    <div className="mt-4 border-t border-border pt-3">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <p className="text-sm font-medium text-foreground">能力面板</p>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Button size="small" onClick={() => addNode([], nodes.length, "新分组")}>
            + 新增分组
          </Button>
          <Select
            size="small"
            className="w-40"
            value=""
            placeholder="应用模板"
            aria-label="应用面板模板"
            popupMatchSelectWidth={false}
            options={[
              { value: "", label: "应用模板", disabled: true },
              ...PANEL_TEMPLATES.map((t) => ({ value: t.id, label: t.label })),
            ]}
            onChange={(value) => {
              const template = PANEL_TEMPLATES.find((t) => t.id === value);
              if (template !== undefined) applyTemplate(template.id, template.label);
            }}
          />
          <Select
            size="small"
            className="w-40"
            value=""
            placeholder={copyLoading ? "读取中…" : "从角色复制"}
            aria-label="从角色复制面板结构"
            popupMatchSelectWidth={false}
            onOpenChange={(open) => {
              if (open) void loadCopyCandidates();
            }}
            options={[
              { value: "", label: copyLoading ? "读取中…" : "从角色复制", disabled: true },
              ...(copyCandidates ?? []).map((c) => ({
                value: c.id,
                label: `${c.name}${typeof c.summary.role === "string" ? `（${c.summary.role}）` : ""}`,
              })),
            ]}
            onChange={(value: string) => void copyFromCharacter(value)}
          />
        </div>
      </div>

      {isEmpty ? (
        <p className="text-xs text-muted-foreground">暂无面板字段</p>
      ) : (
        <div
          className="flex flex-col"
          onDragOver={(e) => {
            if (dragPath !== null) e.preventDefault();
          }}
          onDrop={handleRootDrop}
        >
          <PanelRows
            nodes={nodes}
            parentPath={[]}
            depth={0}
            collapsed={collapsed}
            warnings={warnings}
            editing={editing}
            dropTarget={dropTarget}
            dragPath={dragPath}
            onToggleCollapsed={toggleCollapsed}
            onStartRename={(path, name) => setEditing({ path: panelPathKey(path), draft: name })}
            onEditingChange={(draft) => setEditing((prev) => (prev === null ? null : { ...prev, draft }))}
            onRenameCommit={commitRename}
            onRenameCancel={() => setEditing(null)}
            onAddSibling={(path) =>
              addNode(path.slice(0, -1), (path[path.length - 1] ?? 0) + 1, "新字段")
            }
            onAddChild={addChild}
            onDelete={handleDelete}
            onLeafValueCommit={(path, raw) => commit(setPanelLeafValue(nodes, path, raw))}
            onDragStart={handleDragStart}
            onRowDragOver={handleRowDragOver}
            onDragEnd={() => {
              setDragPath(null);
              setDropTarget(null);
            }}
            onDrop={handleDrop}
          />
        </div>
      )}

      {pendingDelete !== null && (
        <ConfirmDialog
          title={`删除「${pendingDelete.name}」及其全部子字段？`}
          description="该分组下的所有子字段与取值将一并移除（保存后不可撤销）。"
          confirmLabel="删除"
          danger
          onConfirm={async () => {
            commit(removePanelNode(nodes, pendingDelete.path));
          }}
          onClose={() => setPendingDelete(null)}
        />
      )}

      {pendingReplace !== null && (
        <ConfirmDialog
          title={`${pendingReplace.label}？`}
          description="将整体替换当前能力面板结构，现有字段与取值会丢失（保存后不可撤销）。"
          confirmLabel="替换"
          danger
          onConfirm={async () => {
            commit(cloneAbilityPanel(pendingReplace.panel));
          }}
          onClose={() => setPendingReplace(null)}
        />
      )}
    </div>
  );
}

function PanelRows({
  nodes,
  parentPath,
  depth,
  collapsed,
  warnings,
  editing,
  dropTarget,
  dragPath,
  onToggleCollapsed,
  onStartRename,
  onEditingChange,
  onRenameCommit,
  onRenameCancel,
  onAddSibling,
  onAddChild,
  onDelete,
  onLeafValueCommit,
  onDragStart,
  onRowDragOver,
  onDragEnd,
  onDrop,
}: {
  nodes: readonly AbilityPanelNode[];
  parentPath: PanelIndexPath;
  depth: number;
  collapsed: readonly string[];
  warnings: Map<string, string>;
  editing: { path: string; draft: string } | null;
  dropTarget: PanelDragTarget;
  dragPath: string | null;
  onToggleCollapsed: (key: string) => void;
  onStartRename: (path: PanelIndexPath, name: string) => void;
  onEditingChange: (draft: string) => void;
  onRenameCommit: () => void;
  onRenameCancel: () => void;
  onAddSibling: (path: PanelIndexPath) => void;
  onAddChild: (path: PanelIndexPath, node: AbilityPanelNode) => void;
  onDelete: (path: PanelIndexPath, node: AbilityPanelNode) => void;
  onLeafValueCommit: (path: PanelIndexPath, raw: string) => void;
  onDragStart: (e: DragEvent, key: string) => void;
  onRowDragOver: (e: DragEvent, key: string) => void;
  onDragEnd: () => void;
  onDrop: (e: DragEvent) => void;
}) {
  return (
    <>
      {nodes.map((node, index) => {
        const path = [...parentPath, index];
        const key = panelPathKey(path);
        const branch = isAbilityBranch(node);
        const isCollapsed = collapsed.includes(key);
        const warning = warnings.get(key);
        const target =
          dropTarget?.path === key && dropTarget.reject !== true ? dropTarget.placement : null;
        const isDragging = dragPath === key;
        return (
          <div key={key}>
            <div
              draggable
              onDragStart={(e) => onDragStart(e, key)}
              onDragOver={(e) => onRowDragOver(e, key)}
              onDragEnd={onDragEnd}
              onDrop={onDrop}
              style={{ paddingLeft: depth * 16 + 4 }}
              className={cn(
                "group relative flex items-center gap-1 rounded-md py-0.5 pr-1 hover:bg-muted/60",
                target === "on" && "bg-primary/10 ring-1 ring-primary/30 ring-inset",
                isDragging && "opacity-50",
              )}
            >
              {target === "before" && <DropIndicator position="top" />}
              {target === "after" && <DropIndicator position="bottom" />}

              {branch ? (
                <Button
                  color="default"
                  variant="text"
                  size="small"
                  aria-label={isCollapsed ? `展开「${node.name}」` : `收起「${node.name}」`}
                  onClick={() => onToggleCollapsed(key)}
                  icon={
                    <RightOutlined
                      className={cn("text-xs transition-transform", !isCollapsed && "rotate-90")}
                    />
                  }
                />
              ) : (
                <span className="w-6 shrink-0" aria-hidden="true" />
              )}

              {editing?.path === key ? (
                <>
                  <Input
                    size="small"
                    autoFocus
                    className="max-w-48"
                    value={editing.draft}
                    aria-label="字段名"
                    onChange={(e) => onEditingChange(e.target.value)}
                    onBlur={onRenameCommit}
                    onPressEnter={onRenameCommit}
                    onKeyDown={(e: KeyboardEvent) => {
                      if (e.key === "Escape") onRenameCancel();
                    }}
                  />
                  {editing.draft.trim() === "" && (
                    <FieldError as="span" className="shrink-0">
                      名字不能为空
                    </FieldError>
                  )}
                </>
              ) : (
                <button
                  type="button"
                  title="点击改名"
                  onClick={() => onStartRename(path, node.name)}
                  className={cn(
                    "min-w-0 truncate text-left text-sm text-foreground",
                    "hover:underline",
                    branch && "font-medium",
                  )}
                >
                  {node.name}
                </button>
              )}

              {!branch && (
                <LeafValueInput
                  value={node.value}
                  onCommit={(raw) => onLeafValueCommit(path, raw)}
                />
              )}

              <span className="ml-auto flex shrink-0 items-center opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                <Button
                  color="default"
                  variant="text"
                  size="small"
                  title="新增同级"
                  aria-label={`在「${node.name}」后新增同级字段`}
                  onClick={() => onAddSibling(path)}
                  icon={<InsertRowBelowOutlined className="text-sm" />}
                />
                <Button
                  color="default"
                  variant="text"
                  size="small"
                  title="新增子级"
                  aria-label={`在「${node.name}」下新增子字段`}
                  onClick={() => onAddChild(path, node)}
                  icon={<PlusOutlined className="text-sm" />}
                />
                <Button
                  color="default"
                  variant="text"
                  size="small"
                  title="改名"
                  aria-label={`改名「${node.name}」`}
                  onClick={() => onStartRename(path, node.name)}
                  icon={<EditOutlined className="text-sm" />}
                />
                <Button
                  color="default"
                  variant="text"
                  size="small"
                  title="删除"
                  aria-label={`删除「${node.name}」`}
                  onClick={() => onDelete(path, node)}
                  icon={<DeleteOutlined className="text-sm" />}
                />
              </span>
            </div>

            {warning !== undefined && (
              <p
                className="flex items-center gap-1 text-xs text-muted-foreground"
                style={{ paddingLeft: depth * 16 + 34 }}
              >
                <ExclamationCircleOutlined className="text-xs" />
                {warning}
              </p>
            )}

            {branch && !isCollapsed && (
              <PanelRows
                nodes={node.children ?? []}
                parentPath={path}
                depth={depth + 1}
                collapsed={collapsed}
                warnings={warnings}
                editing={editing}
                dropTarget={dropTarget}
                dragPath={dragPath}
                onToggleCollapsed={onToggleCollapsed}
                onStartRename={onStartRename}
                onEditingChange={onEditingChange}
                onRenameCommit={onRenameCommit}
                onRenameCancel={onRenameCancel}
                onAddSibling={onAddSibling}
                onAddChild={onAddChild}
                onDelete={onDelete}
                onLeafValueCommit={onLeafValueCommit}
                onDragStart={onDragStart}
                onRowDragOver={onRowDragOver}
                onDragEnd={onDragEnd}
                onDrop={onDrop}
              />
            )}
          </div>
        );
      })}
    </>
  );
}

function PanelReadOnlyRows({
  nodes,
  depth,
}: {
  nodes: readonly AbilityPanelNode[];
  depth: number;
}) {
  return (
    <div className="flex flex-col">
      {nodes.map((node, index) => {
        const branch = isAbilityBranch(node);
        return (
          <div key={`${depth}.${index}.${node.name}`}>
            <div
              className="flex items-baseline gap-2 py-0.5 text-sm"
              style={{ paddingLeft: depth * 16 + 4 }}
            >
              <span
                className={cn(
                  "min-w-0 truncate",
                  branch ? "font-medium text-foreground" : "shrink-0 text-muted-foreground",
                )}
              >
                {node.name}
              </span>
              {!branch && node.value !== undefined && (
                <span className="min-w-0 flex-1 truncate text-foreground">
                  {valueText(node.value)}
                </span>
              )}
            </div>
            {branch && <PanelReadOnlyRows nodes={node.children ?? []} depth={depth + 1} />}
          </div>
        );
      })}
    </div>
  );
}

function LeafValueInput({
  value,
  onCommit,
}: {
  value: string | number | undefined;
  onCommit: (raw: string) => void;
}) {
  const external = valueText(value);
  const [draft, setDraft] = useState(external);

  useEffect(() => {
    setDraft(external);
  }, [external]);

  function commit(): void {
    if (draft === external) return;
    onCommit(draft);
  }

  return (
    <Input
      size="small"
      className="max-w-40"
      value={draft}
      aria-label="字段值"
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onPressEnter={commit}
    />
  );
}
