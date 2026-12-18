import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type DragEvent, type KeyboardEvent, type MouseEvent, type ReactNode, type RefObject, type SetStateAction } from "react";
import { Button } from "antd";
import { buildDeductionMarks, type OutlineNode, type ProjectConfig } from "@whispering233/ai-editor-shared";
import {
  ArrowLeftOutlined,
  AimOutlined,
  BranchesOutlined,
  ClearOutlined,
  DeleteOutlined,
  MinusSquareOutlined,
  PlusOutlined,
  PlusSquareOutlined,
  RightOutlined,
} from "@ant-design/icons";
import { CHILD_TYPE, TYPE_LABEL } from "../components/outline/dialogs";
import { InlineInput } from "../components/outline/inline-input";
import { NodeHookMarkBadge } from "../components/outline/node-hook-badge";
import { OutlineFilterControl } from "../components/outline/outline-filter-control";
import { OutlineSearchRow } from "../components/outline/outline-search-row";
import { TypeChip } from "@/components/ui/tag-chip";
import { DropIndicator } from "@/components/ui/drop-indicator";
import { PanelHeader } from "@/components/ui/panel-header";
import { PanelToggleButton } from "@/components/ui/panel-toggle-button";
import { ResizeHandle } from "@/components/ui/resize-handle";
import { useMediaQuery } from "../hooks/use-media-query";
import {
  OUTLINE_RAIL_DEFAULT_WIDTH_CSS,
  useOutlineRail,
} from "../hooks/use-outline-rail";
import OutlineDetail from "./OutlineDetail";
import { DetailPane } from "./detail-pane";
import { RowContextMenu } from "@/components/entity/row-context-menu";
import { EmptyState } from "@/components/ui/empty-state";
import { NoProjectEmpty } from "@/components/ui/no-project-empty";
import { skeletonClass } from "@/lib/styles";
import { ErrorBanner } from "@/components/ui/error-banner";
import {
  ApiError,
  createOutlineNode,
  deleteOutlineNode,
  moveOutlineNode,
  updateOutlineNode,
  type OutlineNodeType,
} from "../lib/api";
import { type NodeHookMark } from "../lib/outline-hooks";
import { loadHookMarks } from "../lib/hook-marks";
import { setCurrentPosition } from "../lib/current-position";
import {
  clearDeductionMarks,
  deductionMarkTitle,
  deductionMenuLabel,
  isDeductionMarkHost,
  submitDeductionMarks,
  toggledDeductionNodes,
} from "../lib/deduction";
import {
  canMoveTo,
  deleteInvalidatesSelection,
  dropInsertOrder,
  editFailureRecovery,
  EMPTY_OUTLINE_FILTER,
  filterOutlineNodes,
  findNode,
  findNodeChildren,
  findNodePath,
  initialCollapsedNodes,
  isNoopDrop,
  isOutlineFilterActive,
  numberOutline,
  ROOT_NODE_ID,
  resolveDropPlan,
  sameDragTarget,
  shouldCommitSummary,
  shouldCommitTitle,
  type DragTarget,
  type OutlineFilter,
} from "../lib/outline-tree";
import { chapterTagPool } from "../lib/outline-detail";
import { cn } from "../lib/utils";
import { tagTintClass } from "../lib/tag-tint";
import { outlineTagsFromData, previewOutlineTags } from "../lib/outline-tags";
import { focusNewItem } from "../lib/new-item-focus";
import { useSaveShortcut } from "../lib/save-shortcut";
import { confirmLeave } from "../lib/leave-guard";
import { navigate } from "../hooks/use-route";
import { useOutlineLoader } from "../hooks/use-outline-loader";
import { useDataRefresh } from "../hooks/use-data-refresh";
import { useCancellableEffect } from "../hooks/use-cancellable-effect";
import { useHighlightTimer } from "../hooks/use-highlight-timer";
import { useProjectStore } from "../stores/project";
import { useUiStore } from "../stores/ui";
import { matchOutlineNodes } from "../lib/outline-search";

type EditingState = { nodeId: string; field: "title" | "summary" } | null;

type CreatingState = { parentId: string; type: OutlineNodeType } | null;

function errorCode(err: unknown): string | null {
  return err instanceof ApiError ? err.code : null;
}

type OutlineDeductionMark = ReturnType<typeof buildDeductionMarks>[number];

interface OutlineTreeRenderContext {
  filterActive: boolean;
  collapsed: Set<string>;
  config: ProjectConfig | null;
  editing: EditingState;
  dragTarget: DragTarget;
  dragNodeId: string | null;
  creatingAt: CreatingState;
  focusedNodeId: string | null;
  nodeId: string | undefined;
  labels: Map<string, string>;
  deduction: { marks: OutlineDeductionMark[]; byNode: Map<string, OutlineDeductionMark> };
  hookMarks: Map<string, NodeHookMark[]> | null;
  editingValue: string;
  createValue: string;
  setEditingValue: Dispatch<SetStateAction<string>>;
  setCreateValue: Dispatch<SetStateAction<string>>;
  busy: boolean;
  handleDragStart: (e: DragEvent<HTMLDivElement>, node: OutlineNode) => void;
  handleDragEnd: () => void;
  handleDragOver: (e: DragEvent<HTMLDivElement>, targetNodeId: string) => void;
  handleDragLeave: (e: DragEvent<HTMLDivElement>, targetNodeId: string) => void;
  handleDrop: (e: DragEvent<HTMLDivElement>, targetNodeId: string) => Promise<void>;
  handleRowClick: (e: MouseEvent<HTMLDivElement>, node: OutlineNode) => Promise<void>;
  handleRowKeyDown: (e: KeyboardEvent<HTMLDivElement>, node: OutlineNode) => void;
  toggleCollapsed: (id: string) => void;
  handleEditKeyDown: (
    node: OutlineNode,
    field: "title" | "summary",
  ) => (e: KeyboardEvent<HTMLInputElement>) => void;
  commitEdit: (node: OutlineNode, field: "title" | "summary") => Promise<boolean | undefined>;
  startEdit: (node: OutlineNode, field: "title" | "summary") => void;
  handleDelete: (node: OutlineNode) => Promise<void>;
  handleToggleDeduction: (node: OutlineNode) => Promise<void>;
  handleSetCurrentPosition: (node: OutlineNode) => Promise<void>;
  startCreate: (parentId: string, type: OutlineNodeType) => void;
  handleCreateKeyDown: (e: KeyboardEvent<HTMLInputElement>) => void;
  cancelCreate: () => void;
}

function renderOutlineNodes(
  context: OutlineTreeRenderContext,
  nodes: OutlineNode[],
  depth: number,
): ReactNode {
  const {
    filterActive,
    collapsed,
    config,
    editing,
    dragTarget,
    dragNodeId,
    creatingAt,
    focusedNodeId,
    nodeId,
    labels,
    deduction,
    hookMarks,
    editingValue,
    createValue,
    setEditingValue,
    setCreateValue,
    busy,
    handleDragStart,
    handleDragEnd,
    handleDragOver,
    handleDragLeave,
    handleDrop,
    handleRowClick,
    handleRowKeyDown,
    toggleCollapsed,
    handleEditKeyDown,
    commitEdit,
    startEdit,
    handleDelete,
    handleToggleDeduction,
    handleSetCurrentPosition,
    startCreate,
    handleCreateKeyDown,
    cancelCreate,
  } = context;
  return nodes.map((node) => {
    const hasChildren = node.type !== "scene" && (node.children?.length ?? 0) > 0;
    const isCollapsed = !filterActive && collapsed.has(node.id);
    const isCurrent = config?.currentPosition === node.id;
    const editingTitle = editing?.nodeId === node.id && editing.field === "title";
    const editingSummary = editing?.nodeId === node.id && editing.field === "summary";
    const insertBefore = dragTarget?.kind === "before" && dragTarget.nodeId === node.id;
    const insertAfter = dragTarget?.kind === "after" && dragTarget.nodeId === node.id;
    const dropInside = dragTarget?.kind === "inside" && dragTarget.nodeId === node.id;
    const isDragging = dragNodeId === node.id;
    const creatingHere = creatingAt?.parentId === node.id;
    const focused = node.id === focusedNodeId;
    const selected = nodeId === node.id;
    const numberLabel = labels.get(node.id);
    const deductionMark = deduction.byNode.get(node.id);
    const chapterTags = node.type === "chapter" ? outlineTagsFromData(node.data) : [];
    const tagPreview = previewOutlineTags(chapterTags);
    const childType = CHILD_TYPE[node.type];
    const rowProps = {
      "data-node-id": node.id,
      draggable: !filterActive && !editingTitle && !editingSummary && !isDragging && !busy,
      tabIndex: -1,
      onDragStart: (e: DragEvent<HTMLDivElement>) => handleDragStart(e, node),
      onDragEnd: handleDragEnd,
      onDragOver: (e: DragEvent<HTMLDivElement>) => handleDragOver(e, node.id),
      onDragLeave: (e: DragEvent<HTMLDivElement>) => handleDragLeave(e, node.id),
      onDrop: (e: DragEvent<HTMLDivElement>) => void handleDrop(e, node.id),
      "aria-current": selected ? ("page" as const) : undefined,
      onClick: (e: MouseEvent<HTMLDivElement>) => void handleRowClick(e, node),
      onKeyDown: (e: KeyboardEvent<HTMLDivElement>) => handleRowKeyDown(e, node),
      className: cn(
        "relative cursor-grab rounded-md px-2 py-1 transition-colors hover:bg-muted/60 active:cursor-grabbing",
        focused && "bg-primary/10 ring-1 ring-primary/30 ring-inset",
        isDragging && "opacity-50",
        selected && "bg-accent",
        dropInside && "bg-primary/10 ring-1 ring-primary/30 ring-inset",
      ),
      style: { paddingLeft: depth * 20 + 8 },
      title: "拖动到目标行即可移动（上半=插前、下半=插后；目标行可承载时整行=落为子级）",
    };
    const rowChildren = (
      <>
        <div className="flex items-center gap-2">
          {hasChildren && filterActive ? (
            <span className="-ml-2 w-6 shrink-0" />
          ) : hasChildren ? (
            <Button
              color="default"
              variant="text"
              size="small"
              className="-ml-2"
              onClick={(e) => {
                e.stopPropagation();
                toggleCollapsed(node.id);
              }}
              aria-label={isCollapsed ? "展开" : "折叠"}
              icon={
                <RightOutlined
                  className={cn("text-sm transition-transform", !isCollapsed && "rotate-90")}
                />
              }
            />
          ) : (
            <span className="-ml-2 w-6 shrink-0" />
          )}
          <TypeChip
            tone={node.type === "volume" ? "default" : "soft"}
            className={cn(
              "shrink-0 justify-center tabular-nums",
              numberLabel !== undefined ? "min-w-14" : "w-7",
            )}
          >
            {numberLabel ?? TYPE_LABEL[node.type]}
          </TypeChip>
          {editingTitle ? (
            <InlineInput
              value={editingValue}
              onChange={setEditingValue}
              onKeyDown={handleEditKeyDown(node, "title")}
              onBlur={() => void commitEdit(node, "title")}
              placeholder="标题"
            />
          ) : (
            <span
              className={cn(
                "min-w-0 cursor-text truncate text-sm hover:underline",
                "text-foreground",
              )}
              title="点击编辑标题"
              onClick={(e) => {
                e.stopPropagation();
                startEdit(node, "title");
              }}
            >
              {node.title}
            </span>
          )}
          {hookMarks !== null && (hookMarks.get(node.id)?.length ?? 0) > 0 && (
            <span className="flex shrink-0 items-center gap-0.5">
              {(hookMarks.get(node.id) ?? []).map((mark) => (
                <NodeHookMarkBadge key={`${mark.relationType}-${mark.hookId}`} mark={mark} />
              ))}
            </span>
          )}
          <span className="ml-auto flex shrink-0 items-center gap-1">
            {deductionMark !== undefined && (
              <TypeChip
                className="shrink-0"
                title={deductionMarkTitle(deductionMark, deduction.marks.length)}
              >
                <BranchesOutlined aria-label={deductionMark.label} />
              </TypeChip>
            )}
            {isCurrent && (
              <TypeChip className="shrink-0" title="阅读进度">
                <AimOutlined aria-label="阅读进度" />
              </TypeChip>
            )}
            {childType !== null && (
              <Button
                color="default"
                variant="text"
                size="small"
                title={`新建${TYPE_LABEL[childType]}`}
                aria-label={`在《${node.title}》下新建${TYPE_LABEL[childType]}`}
                onClick={(e) => {
                  e.stopPropagation();
                  startCreate(node.id, childType);
                }}
                icon={<PlusOutlined className="text-sm" />}
              />
            )}
            <Button
              color="default"
              variant="text"
              size="small"
              title="移入回收站"
              aria-label="移入回收站"
              onClick={(e) => {
                e.stopPropagation();
                void handleDelete(node);
              }}
              icon={<DeleteOutlined className="text-sm" />}
            />
          </span>
        </div>
        {editingSummary || node.summary ? (
          <div className="mt-0.5 flex items-center gap-2">
            <span className="-ml-2 w-6 shrink-0" />
            <span className={cn("shrink-0", numberLabel !== undefined ? "min-w-14" : "w-7")} />
            {editingSummary ? (
              <InlineInput
                value={editingValue}
                onChange={setEditingValue}
                onKeyDown={handleEditKeyDown(node, "summary")}
                onBlur={() => void commitEdit(node, "summary")}
                placeholder="摘要"
              />
            ) : (
              <span
                className="min-w-0 cursor-text truncate text-xs text-muted-foreground hover:underline"
                title="点击编辑摘要"
                onClick={(e) => {
                  e.stopPropagation();
                  startEdit(node, "summary");
                }}
              >
                {node.summary}
              </span>
            )}
          </div>
        ) : null}
        {chapterTags.length > 0 && (
          <div className="mt-0.5 flex min-w-0 items-center gap-2">
            <span className="-ml-2 w-6 shrink-0" />
            <span className={cn("shrink-0", numberLabel !== undefined ? "min-w-14" : "w-7")} />
            <span className="flex min-w-0 items-center gap-1">
              {tagPreview.visible.map((tag) => (
                <span
                  key={tag}
                  title={tag}
                  className={cn(
                    "min-w-0 truncate rounded-sm px-1 text-xs text-foreground",
                    tagTintClass(tag),
                  )}
                >
                  #{tag}
                </span>
              ))}
              {tagPreview.overflow > 0 && (
                <span
                  className="shrink-0 text-xs text-muted-foreground"
                  title={chapterTags.map((tag) => `#${tag}`).join(" ")}
                >
                  +{tagPreview.overflow}
                </span>
              )}
            </span>
          </div>
        )}
        {insertBefore && <DropIndicator position="top" />}
        {insertAfter && <DropIndicator position="bottom" />}
      </>
    );
    return (
      <div key={node.id}>
        {editingTitle || editingSummary ? (
          <div {...rowProps}>{rowChildren}</div>
        ) : (
          <RowContextMenu
            focus={{ focus_node_id: node.id }}
            source={{ type: "outline_node", id: node.id, name: node.title, nodeType: node.type }}
            onCreated={() => useUiStore.getState().notifyDataChanged()}
            extraItems={
              isDeductionMarkHost(node.type)
                ? [
                    {
                      key: "deduction-mark",
                      icon: <BranchesOutlined />,
                      label: deductionMenuLabel(deductionMark !== undefined),
                      onClick: () => void handleToggleDeduction(node),
                    },
                    {
                      key: "set-current-position",
                      icon: <AimOutlined />,
                      label: "设为阅读进度",
                      disabled: isCurrent,
                      onClick: () => void handleSetCurrentPosition(node),
                    },
                  ]
                : undefined
            }
            trigger={<div {...rowProps} />}
          >
            {rowChildren}
          </RowContextMenu>
        )}
        {hasChildren && !isCollapsed && <div>{renderOutlineNodes(context, node.children ?? [], depth + 1)}</div>}
        {creatingHere && (
          <div
            className="flex items-center gap-2 rounded-md px-2 py-1"
            style={{ paddingLeft: (depth + 1) * 20 + 8 }}
          >
            <span className="-ml-2 w-6 shrink-0" />
            <TypeChip
              tone={creatingAt.type === "volume" ? "default" : "soft"}
              className={cn(
                "h-5 shrink-0 justify-center",
                creatingAt.type === "scene" ? "w-7" : "min-w-14",
              )}
            >
              {TYPE_LABEL[creatingAt.type]}
            </TypeChip>
            <InlineInput
              value={createValue}
              onChange={setCreateValue}
              onKeyDown={handleCreateKeyDown}
              onBlur={cancelCreate}
              placeholder={`新${TYPE_LABEL[creatingAt.type]}标题，Enter 创建`}
            />
          </div>
        )}
      </div>
    );
  });
}

interface OutlineEmptyStateProps {
  creatingAt: CreatingState;
  createValue: string;
  setCreateValue: Dispatch<SetStateAction<string>>;
  handleCreateKeyDown: (e: KeyboardEvent<HTMLInputElement>) => void;
  cancelCreate: () => void;
  startCreate: (parentId: string, type: OutlineNodeType) => void;
}

function OutlineEmptyState({
  creatingAt,
  createValue,
  setCreateValue,
  handleCreateKeyDown,
  cancelCreate,
  startCreate,
}: OutlineEmptyStateProps) {
  if (creatingAt?.parentId === ROOT_NODE_ID) {
    return (
      <EmptyState
        action={
          <div className="mx-auto max-w-sm">
            <RootCreateRow
              value={createValue}
              onChange={setCreateValue}
              onKeyDown={handleCreateKeyDown}
              onCancel={cancelCreate}
            />
          </div>
        }
      >
        输入第一卷标题，Enter 创建
      </EmptyState>
    );
  }
  return (
    <EmptyState
      action={
        <Button type="primary" onClick={() => startCreate(ROOT_NODE_ID, "volume")}>
          新建第一卷
        </Button>
      }
    >
      大纲还是空的，先建第一卷
      <span className="mt-1 block text-xs text-muted-foreground/70">
        大纲是三层结构：卷 → 章 → 场景
      </span>
    </EmptyState>
  );
}

function describeOutlineError(code: string | null): string {
  switch (code) {
    case "OUTLINE_NODE_NOT_FOUND":
      return "节点不存在（可能已被彻底删除），大纲已刷新";
    case "CLIENT_NETWORK_ERROR":
      return "无法连接服务，请确认 ai-editor 服务已启动";
    default:
      return "操作失败，请稍后重试";
  }
}

function RootCreateRow({
  value,
  onChange,
  onKeyDown,
  onCancel,
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => void;
  onCancel: () => void;
  className?: string;
}) {
  return (
    <div className={cn("flex items-center gap-2 rounded-md px-2 py-1", className)}>
      <span className="-ml-2 w-6 shrink-0" />
      <TypeChip className="min-w-14 shrink-0 justify-center">{TYPE_LABEL.volume}</TypeChip>
      <InlineInput
        value={value}
        onChange={onChange}
        onKeyDown={onKeyDown}
        onBlur={onCancel}
        placeholder="新卷标题，Enter 创建"
      />
    </div>
  );
}

function OutlineSkeleton() {
  return (
    <div className="space-y-2 rounded-md border border-border p-3">
      {Array.from({ length: 6 }, (_, i) => (
        <div
          key={i}
          className={cn(skeletonClass, "h-5")}
          style={{ width: `${92 - (i % 3) * 24}%`, marginLeft: (i % 3) * 20 }}
        />
      ))}
    </div>
  );
}

export default function Outline({ nodeId }: { nodeId?: string }) {
  const outline = useProjectStore((s) => s.outline);
  const outlineError = useProjectStore((s) => s.outlineError);
  const config = useProjectStore((s) => s.config);
  const configLoading = useProjectStore((s) => s.configLoading);
  const { reload, retry: retryOutline } = useOutlineLoader({ withMetadata: true });
  useDataRefresh(() => void reload());
  const isDesktop = useMediaQuery("(min-width: 1024px)");
  const {
    layout: railLayout,
    resizing,
    railRef,
    startResize,
    moveResize,
    endResize,
    toggleCollapse: toggleRailCollapse,
    toggleDetail,
  } = useOutlineRail(isDesktop);

  const railCollapsed = isDesktop && railLayout.collapsed;
  const detailHidden = isDesktop && !railCollapsed && railLayout.detailCollapsed;
  const focusTarget = useUiStore((s) => s.focusOutlineNodeId);
  useEffect(() => {
    if (focusTarget === null || outline === null || !railCollapsed) return;
    if (findNodePath(outline.children, focusTarget) === null) return;
    toggleRailCollapse();
  }, [focusTarget, outline, railCollapsed, toggleRailCollapse]);
  const noProject = config === null && !configLoading;
  const confirmDiscard = confirmLeave;

  function toggleDetailWithGuard() {
    if (railLayout.detailCollapsed) {
      toggleDetail();
      return;
    }
    void confirmDiscard().then((ok) => {
      if (ok) toggleDetail();
    });
  }

  const selectedNode =
    outline !== null && nodeId !== undefined ? findNode(outline.children, nodeId) : null;

  const railToggle = isDesktop ? (
    <PanelToggleButton
      side="left"
      collapsed={railCollapsed}
      label="大纲树"
      onToggle={toggleRailCollapse}
    />
  ) : undefined;
  const detailToggle = isDesktop ? (
    <PanelToggleButton
      side="right"
      collapsed={railLayout.detailCollapsed}
      label="右侧详情"
      onToggle={toggleDetailWithGuard}
    />
  ) : undefined;

  const detailSkeleton = (
    <div className="space-y-2 rounded-md border border-border p-3">
      {Array.from({ length: 5 }, (_, i) => (
        <div key={i} className={cn(skeletonClass, "h-5")} style={{ width: `${92 - i * 12}%` }} />
      ))}
    </div>
  );

  const detailPaneBase = {
    leading: railCollapsed ? railToggle : undefined,
    actions: !railCollapsed ? detailToggle : undefined,
  };

  let detail: ReactNode;
  if (noProject) {
    detail = (
      <DetailPane {...detailPaneBase}>
        <NoProjectEmpty message="未打开项目，无法查看大纲详情" />
      </DetailPane>
    );
  } else if (outline === null) {
    detail = (
      <DetailPane {...detailPaneBase}>
        {outlineError === null ? (
          detailSkeleton
        ) : (
          <ErrorBanner
            className="shrink-0"
            message="大纲加载失败，详情暂不可用"
            onRetry={retryOutline}
          />
        )}
      </DetailPane>
    );
  } else if (nodeId === undefined) {
    detail = (
      <DetailPane {...detailPaneBase}>
        {outline.children.length === 0 ? (
          <EmptyState padding="sm">还没有大纲，先在左侧新建第一卷</EmptyState>
        ) : (
          <p className="text-sm text-muted-foreground">
            {railCollapsed
              ? "从页头左侧展开大纲树，选择卷、章或场查看详情"
              : "从左侧选择一个卷、章或场查看详情"}
          </p>
        )}
      </DetailPane>
    );
  } else if (selectedNode === null) {
    detail = (
      <DetailPane {...detailPaneBase}>
        <EmptyState
          padding="sm"
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button href="#/trash" className="whitespace-nowrap">
                去回收站
              </Button>
              <Button href="#/outline" className="whitespace-nowrap">
                返回大纲
              </Button>
            </div>
          }
        >
          该节点不存在或已被删除
        </EmptyState>
      </DetailPane>
    );
  } else {
    detail = (
      <OutlineDetail
        key={nodeId}
        node={selectedNode}
        nodeId={nodeId}
        onReload={reload}
        leading={railCollapsed ? railToggle : undefined}
        headerActions={!railCollapsed ? detailToggle : undefined}
        onNavigate={async (path) => {
          if (await confirmDiscard()) navigate(path);
        }}
      />
    );
  }

  const showRail = !railCollapsed && (isDesktop || nodeId === undefined);

  return (
    <section
      className={cn(
        "-m-6 flex h-[calc(100%+3rem)] min-h-0 overflow-hidden",
        resizing && "select-none",
      )}
    >
      {showRail && (
        <OutlineRail
          railRef={railRef}
          nodeId={nodeId}
          reload={reload}
          retry={retryOutline}
          confirmDiscard={confirmDiscard}
          width={
            isDesktop && !detailHidden
              ? (railLayout.width ?? OUTLINE_RAIL_DEFAULT_WIDTH_CSS)
              : undefined
          }
          leading={!detailHidden ? railToggle : undefined}
          className={isDesktop && !detailHidden ? undefined : "w-full border-r-0"}
          detailCollapsed={isDesktop ? railLayout.detailCollapsed : undefined}
          onToggleDetail={detailHidden ? toggleDetailWithGuard : undefined}
        />
      )}
      {isDesktop && !railCollapsed && !detailHidden && (
        <ResizeHandle
          label="调整大纲树宽度"
          active={resizing}
          onStart={startResize}
          onMove={moveResize}
          onEnd={endResize}
        />
      )}
      {!detailHidden && (isDesktop || nodeId !== undefined) && (
        <div className={cn("flex min-h-0 min-w-0 flex-1 flex-col p-6", isDesktop && "pt-0")}>
          {!isDesktop && nodeId !== undefined && (
            <a
              href="#/outline"
              onClick={(e) => {
                e.preventDefault();
                void confirmDiscard().then((ok) => {
                  if (ok) navigate("/outline");
                });
              }}
              className="flex h-8 shrink-0 items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground"
            >
              <ArrowLeftOutlined className="text-xs" />
              大纲树
            </a>
          )}
          {detail}
        </div>
      )}
    </section>
  );
}

function OutlineRail({
  railRef,
  nodeId,
  reload,
  retry,
  confirmDiscard,
  width,
  className,
  leading,
  detailCollapsed,
  onToggleDetail,
}: {
  railRef: RefObject<HTMLElement | null>;
  nodeId?: string;
  reload: () => Promise<void>;
  retry: () => void;
  confirmDiscard: () => Promise<boolean>;
  width?: number | string;
  className?: string;
  leading?: ReactNode;
  detailCollapsed?: boolean;
  onToggleDetail?: () => void;
}) {
  const outline = useProjectStore((s) => s.outline);
  const outlineLoading = useProjectStore((s) => s.outlineLoading);
  const config = useProjectStore((s) => s.config);
  const configLoading = useProjectStore((s) => s.configLoading);
  const nodeIdRef = useRef(nodeId);
  nodeIdRef.current = nodeId;
  const focusOutlineNodeId = useUiStore((s) => s.focusOutlineNodeId);
  const clearFocusOutlineNode = useUiStore((s) => s.clearFocusOutlineNode);
  const setCurrentFocus = useUiStore((s) => s.setCurrentFocus);

  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  useEffect(() => setSearch(""), [config?.id]);
  const autoCollapsed = useMemo(() => initialCollapsedNodes(outline), [outline]);
  const [userCollapsed, setUserCollapsed] = useState<Set<string> | null>(null);
  const collapsed = userCollapsed ?? autoCollapsed;
  const collapsedRef = useRef(collapsed);
  collapsedRef.current = collapsed;
  const setCollapsed = useCallback((next: Set<string> | ((prev: Set<string>) => Set<string>)) => {
    setUserCollapsed((prev) => (typeof next === "function" ? next(prev ?? collapsedRef.current) : next));
  }, []);
  useEffect(() => setUserCollapsed(null), [config?.id]);
  const [busy, setBusy] = useState(false);
  const [focusedNodeId, setFocusedNodeId] = useState<string | null>(null);

  const [editing, setEditing] = useState<EditingState>(null);
  const [editingValue, setEditingValue] = useState("");
  const [creatingAt, setCreatingAt] = useState<CreatingState>(null);
  const [createValue, setCreateValue] = useState("");
  const [dragNodeId, setDragNodeId] = useState<string | null>(null);
  const [dragTarget, setDragTarget] = useState<DragTarget>(null);
  const [hookMarks, setHookMarks] = useState<Map<string, NodeHookMark[]> | null>(null);
  const [filter, setFilter] = useState<OutlineFilter>(EMPTY_OUTLINE_FILTER);
  useEffect(() => setFilter(EMPTY_OUTLINE_FILTER), [config?.id]);
  const filterActive = isOutlineFilterActive(filter);
  const filterTagOptions = useMemo(
    () => chapterTagPool(outline?.children ?? []).map((tag) => tag.value),
    [outline],
  );
  const visibleNodes = useMemo(
    () => filterOutlineNodes(outline?.children ?? [], filter),
    [outline, filter],
  );
  const searchHits = useMemo(() => matchOutlineNodes(visibleNodes, search), [visibleNodes, search]);

  const noProject = config === null && !configLoading;

  const labels = useMemo(() => numberOutline(outline).labels, [outline]);

  const deduction = useMemo(() => {
    const marks = buildDeductionMarks(outline, config?.deductionNodes ?? []);
    return { marks, byNode: new Map(marks.map((mark) => [mark.nodeId, mark])) };
  }, [outline, config?.deductionNodes]);

  const deductionVisible = deduction.marks.length > 0;
  useEffect(() => {
    setCurrentFocus(deductionVisible ? { focus_deduction: true } : null);
  }, [deductionVisible, setCurrentFocus]);

  useCancellableEffect((isCancelled) => {
    if (outline === null) {
      setHookMarks(null);
      return;
    }
    void loadHookMarks().then((marks) => {
      if (!isCancelled()) setHookMarks(marks);
    });
  }, [outline]);

  useHighlightTimer(focusedNodeId, () => setFocusedNodeId(null));

  useEffect(() => {
    if (focusOutlineNodeId === null || outline === null) return;
    const targetId = focusOutlineNodeId;
    const path = findNodePath(outline.children, targetId);
    if (path === null) {
      clearFocusOutlineNode();
      return;
    }
    setCollapsed((prev) => {
      if (path.every((id) => !prev.has(id))) return prev;
      const next = new Set(prev);
      for (const id of path) next.delete(id);
      return next;
    });
    const t = setTimeout(() => {
      window.location.replace(`#/outline/${targetId}`);
      setFocusedNodeId(targetId);
      clearFocusOutlineNode();
    }, 0);
    return () => clearTimeout(t);
  }, [focusOutlineNodeId, outline, clearFocusOutlineNode]);

  useEffect(() => {
    if (focusedNodeId === null) return;
    const id = focusedNodeId;
    const t = setTimeout(() => focusNewItem(`[data-node-id="${id}"]`), 0);
    return () => clearTimeout(t);
  }, [focusedNodeId]);

  useEffect(() => {
    if (nodeId === undefined || outline === null) return;
    const path = findNodePath(outline.children, nodeId);
    if (path === null) return;
    const ancestors = path.slice(0, -1);
    setCollapsed((prev) => {
      const next = new Set(prev);
      let changed = false;
      for (const id of ancestors) if (next.delete(id)) changed = true;
      return changed ? next : prev;
    });
    const t = setTimeout(() => {
      document
        .querySelector(`[data-node-id="${nodeId}"]`)
        ?.scrollIntoView({ block: "nearest" });
    }, 0);
    return () => clearTimeout(t);
  }, [nodeId, outline]);

  async function afterTreeChanged(expandParentId?: string, focusNodeId?: string) {
    if (expandParentId) expand(expandParentId);
    await reload();
    if (focusNodeId) setFocusedNodeId(focusNodeId);
  }

  function toggleCollapsed(id: string) {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function expand(id: string) {
    setCollapsed((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }

  function collectParentIds(nodes: OutlineNode[], acc: string[] = []): string[] {
    for (const n of nodes) {
      if (n.type !== "scene" && n.children && n.children.length > 0) {
        acc.push(n.id);
        collectParentIds(n.children, acc);
      }
    }
    return acc;
  }

  function startEdit(node: OutlineNode, field: "title" | "summary") {
    cancelCreate();
    setEditing({ nodeId: node.id, field });
    setEditingValue(field === "title" ? node.title : (node.summary ?? ""));
  }

  function cancelEdit() {
    setEditing(null);
    setEditingValue("");
  }

  async function commitEdit(node: OutlineNode, field: "title" | "summary") {
    if (!editing || editing.nodeId !== node.id || editing.field !== field || busy) return false;
    const value = editingValue;
    const commit =
      field === "title"
        ? shouldCommitTitle(node.title, value)
        : shouldCommitSummary(node.summary, value);
    if (!commit) {
      cancelEdit();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await updateOutlineNode(
        node.id,
        field === "title" ? { title: value.trim() } : { summary: value.trim() },
      );
      cancelEdit();
      useUiStore.getState().showToast("已保存");
      await afterTreeChanged();
    } catch (err) {
      const code = errorCode(err);
      if (editFailureRecovery(code) === "abandon") {
        cancelEdit();
        setError(describeOutlineError(code));
        await afterTreeChanged();
        return false;
      }
      setError(describeOutlineError(code));
      return false;
    } finally {
      setBusy(false);
    }
  }

  useSaveShortcut(() => {
    if (editing === null) return;
    const node = findNode(outline?.children ?? [], editing.nodeId);
    if (node) return commitEdit(node, editing.field);
  }, editing !== null);

  function handleEditKeyDown(node: OutlineNode, field: "title" | "summary") {
    return (e: KeyboardEvent<HTMLInputElement>) => {
      if (e.key === "Enter") {
        e.preventDefault();
        void commitEdit(node, field);
      } else if (e.key === "Escape") {
        cancelEdit();
      }
    };
  }

  function startCreate(parentId: string, type: OutlineNodeType) {
    cancelEdit();
    setCreatingAt({ parentId, type });
    setCreateValue("");
    if (parentId !== ROOT_NODE_ID) expand(parentId);
  }

  function cancelCreate() {
    setCreatingAt(null);
    setCreateValue("");
  }

  async function commitCreate() {
    if (!creatingAt) return;
    const title = createValue.trim();
    const { parentId, type } = creatingAt;
    if (!title) {
      cancelCreate();
      return;
    }
    const snapshot = { creatingAt, value: createValue };
    if (!(await confirmDiscard())) {
      setCreatingAt(snapshot.creatingAt);
      setCreateValue(snapshot.value);
      return;
    }
    cancelCreate();
    setError(null);
    try {
      const res = await createOutlineNode({ type, title, parent_id: parentId });
      useUiStore.getState().showToast(`已创建${TYPE_LABEL[type]}《${title}》`);
      await afterTreeChanged(parentId, res.id);
      navigate(`/outline/${res.id}`);
    } catch (err) {
      setError(describeOutlineError(errorCode(err)));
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

  async function handleRowClick(e: MouseEvent<HTMLDivElement>, node: OutlineNode) {
    if ((e.target as HTMLElement).closest("button, input, a")) {
      e.stopPropagation();
      return;
    }
    e.stopPropagation();
    if (dragNodeId !== null) return;
    if (nodeId === node.id) return;
    if (!(await confirmDiscard())) return;
    cancelEdit();
    cancelCreate();
    navigate(`/outline/${node.id}`);
  }

  function handleRowKeyDown(e: KeyboardEvent<HTMLDivElement>, node: OutlineNode) {
    if (e.key !== "Enter") return;
    if (e.target !== e.currentTarget) return;
    const childType = CHILD_TYPE[node.type];
    if (childType === null) return;
    if (editing !== null || creatingAt !== null || dragNodeId !== null || busy) return;
    if (nodeId !== node.id) return;
    e.preventDefault();
    startCreate(node.id, childType);
  }

  function handleDragStart(e: DragEvent, node: OutlineNode) {
    if (filterActive) return;
    e.dataTransfer.setData("text/plain", node.id);
    e.dataTransfer.effectAllowed = "move";
    setDragNodeId(node.id);
    setDragTarget(null);
  }

  function handleDragEnd() {
    setDragNodeId(null);
    setDragTarget(null);
  }

  function insertSideFromEvent(e: DragEvent): "before" | "after" {
    const rect = e.currentTarget.getBoundingClientRect();
    return e.clientY < rect.top + rect.height / 2 ? "before" : "after";
  }

  function handleDragOver(e: DragEvent, targetNodeId: string) {
    e.stopPropagation();
    const nodes = outline?.children ?? [];
    const dragNode = dragNodeId ? findNode(nodes, dragNodeId) : null;
    if (!dragNode) return;
    const plan = resolveDropPlan(nodes, dragNode.id, targetNodeId, insertSideFromEvent(e));
    if (plan === null) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    setDragTarget((prev) => (sameDragTarget(prev, plan.target) ? prev : plan.target));
  }

  function handleDragLeave(e: DragEvent, targetNodeId: string) {
    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
      setDragTarget((prev) =>
        prev !== null && prev.kind !== "root-end" && prev.nodeId === targetNodeId ? null : prev,
      );
    }
  }

  async function runMove(node: OutlineNode, parentId: string, order: number, expandParentId?: string) {
    setBusy(true);
    setError(null);
    try {
      await moveOutlineNode(node.id, { parent_id: parentId, order });
      useUiStore.getState().showToast(`已移动《${node.title}》`);
      await afterTreeChanged(expandParentId);
    } catch (err) {
      setError(describeOutlineError(errorCode(err)));
    } finally {
      setBusy(false);
      setDragNodeId(null);
      setDragTarget(null);
    }
  }

  async function handleDrop(e: DragEvent, targetNodeId: string) {
    e.stopPropagation();
    e.preventDefault();
    if (!dragNodeId) return;
    const nodes = outline?.children ?? [];
    const dragNode = findNode(nodes, dragNodeId);
    if (!dragNode) return;
    const plan = resolveDropPlan(nodes, dragNode.id, targetNodeId, insertSideFromEvent(e));
    if (plan === null) return;
    if (plan.insert.kind !== "end" && plan.insert.nodeId === dragNode.id) {
      setDragNodeId(null);
      setDragTarget(null);
      return;
    }
    const parentChildren = findNodeChildren(nodes, plan.parentId) ?? [];
    const order = dropInsertOrder(parentChildren, plan.insert, dragNode.id);
    if (isNoopDrop(nodes, dragNode.id, plan.parentId, order)) {
      setDragNodeId(null);
      setDragTarget(null);
      return;
    }
    await runMove(dragNode, plan.parentId, order, plan.parentId);
  }

  function handleRootDragOver(e: DragEvent) {
    const dragNode = dragNodeId ? findNode(outline?.children ?? [], dragNodeId) : null;
    if (!dragNode || !canMoveTo(dragNode, ROOT_NODE_ID, outline?.children ?? [])) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    setDragTarget((prev) =>
      sameDragTarget(prev, { kind: "root-end" }) ? prev : { kind: "root-end" },
    );
  }

  function handleRootDragLeave(e: DragEvent) {
    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
      setDragTarget((prev) => (prev?.kind === "root-end" ? null : prev));
    }
  }

  async function handleRootDrop(e: DragEvent) {
    e.preventDefault();
    if (!dragNodeId) return;
    const dragNode = findNode(outline?.children ?? [], dragNodeId);
    if (!dragNode || !canMoveTo(dragNode, ROOT_NODE_ID, outline?.children ?? [])) return;
    const order = dropInsertOrder(outline?.children ?? [], { kind: "end" }, dragNode.id);
    if (isNoopDrop(outline?.children ?? [], dragNode.id, ROOT_NODE_ID, order)) {
      setDragNodeId(null);
      setDragTarget(null);
      return;
    }
    await runMove(dragNode, ROOT_NODE_ID, order);
  }

  async function handleSetCurrentPosition(node: OutlineNode) {
    if (config?.currentPosition === node.id) return;
    await setCurrentPosition(node.id);
  }

  async function handleToggleDeduction(node: OutlineNode) {
    await submitDeductionMarks(toggledDeductionNodes(deduction.marks, node.id));
  }

  async function handleDelete(node: OutlineNode) {
    const treeBefore = outline?.children ?? [];
    setError(null);
    try {
      const res = await deleteOutlineNode(node.id);
      const { children, relations, deltas } = res.cascaded;
      const parts: string[] = [];
      if (children > 0) parts.push(`${children} 个子节点`);
      if (relations > 0) parts.push(`${relations} 条关联`);
      if (deltas > 0) parts.push(`${deltas} 条变化记录`);
      useUiStore
        .getState()
        .showToast(`已移入回收站${parts.length > 0 ? `（含 ${parts.join("、")}）` : ""}`);
      await afterTreeChanged();
      const currentId = nodeIdRef.current;
      if (
        currentId !== undefined &&
        deleteInvalidatesSelection(treeBefore, node.id, currentId)
      ) {
        window.location.replace("#/outline");
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === "OUTLINE_NODE_NOT_FOUND") {
        useUiStore.getState().showToast(describeOutlineError("OUTLINE_NODE_NOT_FOUND"), "error");
        await afterTreeChanged();
        return;
      }
      useUiStore
        .getState()
        .showToast(err instanceof ApiError ? err.message : "删除失败，请重试", "error");
    }
  }

  function renderRootCreateRow() {
    if (creatingAt?.parentId !== ROOT_NODE_ID) return null;
    return (
      <RootCreateRow
        className="mb-1"
        value={createValue}
        onChange={setCreateValue}
        onKeyDown={handleCreateKeyDown}
        onCancel={cancelCreate}
      />
    );
  }

  function renderNodes(nodes: OutlineNode[], depth: number): ReactNode {
    return renderOutlineNodes(
      {
        filterActive,
        collapsed,
        config,
        editing,
        dragTarget,
        dragNodeId,
        creatingAt,
        focusedNodeId,
        nodeId,
        labels,
        deduction,
        hookMarks,
        editingValue,
        createValue,
        setEditingValue,
        setCreateValue,
        busy,
        handleDragStart,
        handleDragEnd,
        handleDragOver,
        handleDragLeave,
        handleDrop,
        handleRowClick,
        handleRowKeyDown,
        toggleCollapsed,
        handleEditKeyDown,
        commitEdit,
        startEdit,
        handleDelete,
        handleToggleDeduction,
        handleSetCurrentPosition,
        startCreate,
        handleCreateKeyDown,
        cancelCreate,
      },
      nodes,
      depth,
    );
  }
  function toggleAllCollapse() {
    if (!outline) return;
    if (collapsed.size > 0) setCollapsed(new Set());
    else setCollapsed(new Set(collectParentIds(outline.children)));
  }

  function renderOutlineBody(): ReactNode {
    if (noProject) return <NoProjectEmpty message="未打开项目，无法编辑大纲" />;
    if (outlineLoading && outline === null) return <OutlineSkeleton />;
    if (outline === null) return <ErrorBanner message="大纲加载失败" onRetry={retry} />;
    if (outline.children.length === 0) {
      return (
        <OutlineEmptyState
          creatingAt={creatingAt}
          createValue={createValue}
          setCreateValue={setCreateValue}
          handleCreateKeyDown={handleCreateKeyDown}
          cancelCreate={cancelCreate}
          startCreate={startCreate}
        />
      );
    }
    return (
      <div
        className={cn(dragTarget?.kind === "root-end" && "ring-1 ring-primary/30 ring-inset")}
        onDragOver={handleRootDragOver}
        onDragLeave={handleRootDragLeave}
        onDrop={(e) => void handleRootDrop(e)}
      >
        {renderRootCreateRow()}
        {filterActive && visibleNodes.length === 0 ? (
          <div className="px-2 py-4 text-sm text-muted-foreground">没有符合筛选条件的节点</div>
        ) : (
          renderNodes(visibleNodes, 0)
        )}
      </div>
    );
  }

  return (
    <aside
      ref={railRef}
      aria-label="大纲树"
      style={width === undefined ? undefined : { width }}
      className={cn("flex min-h-0 shrink-0 flex-col border-r border-border", className)}
    >
      <PanelHeader
        title="大纲"
        leading={leading}
        className="mb-0"
        insetClassName={leading !== undefined || onToggleDetail !== undefined ? "px-6" : undefined}
        actions={
          <>
            <OutlineFilterControl
              filter={filter}
              tagOptions={filterTagOptions}
              onChange={setFilter}
            />
            {deduction.marks.length > 0 && (
              <Button
                color="default"
                variant="text"
                size="small"
                title="清除推演边界"
                aria-label="清除推演边界"
                onClick={() => void clearDeductionMarks()}
                icon={<ClearOutlined className="text-sm" />}
              />
            )}
            <Button
              color="default"
              variant="text"
              size="small"
              title={collapsed.size > 0 ? "全部展开" : "全部折叠"}
              aria-label={collapsed.size > 0 ? "全部展开" : "全部折叠"}
              disabled={!outline || outline.children.length === 0}
              onClick={toggleAllCollapse}
              icon={
                collapsed.size > 0 ? (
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
              title="新建卷"
              aria-label="新建卷"
              disabled={noProject || outline === null}
              onClick={() => startCreate(ROOT_NODE_ID, "volume")}
              icon={<PlusOutlined className="text-sm" />}
            />
            {onToggleDetail !== undefined && (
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

      <OutlineSearchRow
        value={search}
        onChange={setSearch}
        hits={searchHits}
        filterActive={filterActive}
        labels={labels}
        onPick={(hit) => {
          useUiStore.getState().setFocusOutlineNode(hit.id);
          setSearch("");
        }}
      />

      <div
        className="min-h-0 flex-1 overflow-y-auto p-2"
        onClick={(e) => {
          if ((e.target as HTMLElement).closest("button, input, a")) return;
          if (dragNodeId !== null) return;
          if (nodeId === undefined) return;
          void confirmDiscard().then((ok) => {
            if (ok) navigate("/outline");
          });
        }}
      >
        {error && <ErrorBanner className="mb-2" message={error} />}

        {renderOutlineBody()}
      </div>
    </aside>
  );
}
