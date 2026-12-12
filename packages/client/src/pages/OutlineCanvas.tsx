import "@xyflow/react/dist/base.css";
import "../components/outline-canvas/canvas-theme.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Background,
  BackgroundVariant,
  Controls,
  MarkerType,
  MiniMap,
  Panel,
  ReactFlow,
  useEdgesState,
  useNodesState,
  useOnViewportChange,
  useReactFlow,
  useStore,
  type Edge,
  type EdgeChange,
  type NodeChange,
  type OnConnect,
  type OnNodeDrag,
  type NodeTypes,
  type Viewport,
} from "@xyflow/react";
import { ConfigProvider } from "antd";
import type { OutlineTree } from "@whispering233/ai-editor-shared";
import { EmptyState } from "../components/ui/empty-state";
import { ChapterCard, type ChapterCardNode } from "../components/outline-canvas/ChapterCard";
import { CanvasFilterControl } from "../components/outline-canvas/CanvasFilterControl";
import { CanvasSearchControl } from "../components/outline-canvas/CanvasSearchControl";
import { PlotEdgeDrawer } from "../components/outline-canvas/PlotEdgeDrawer";
import { ConfirmDialog } from "../components/outline/dialogs";
import { useOutlineLoader } from "../hooks/use-outline-loader";
import { navigate } from "../hooks/use-route";
import {
  ApiError,
  createRelation,
  deleteRelation,
  listRelations,
  type RelationSummaryItem,
} from "../lib/api";
import {
  CANVAS_CARD_WIDTH,
  CANVAS_MAX_ZOOM,
  CANVAS_MIN_ZOOM,
  canvasCardHeight,
  canvasChapterCards,
  canvasContentBounds,
  canvasLodLevel,
  layoutCanvasChapters,
  pruneCanvasPositions,
  readCanvasState,
  resolveInitialViewport,
  writeCanvasState,
  type CanvasBounds,
  type CanvasChapterCard,
  type CanvasLodLevel,
  type CanvasSavedState,
} from "../lib/outline-canvas-layout";
import {
  applyCanvasFilter,
  canvasTagOptions,
  canvasVolumeOptions,
  EMPTY_CANVAS_FILTER,
  isCanvasFilterActive,
  type CanvasFilter,
} from "../lib/outline-canvas-filter";
import { buildNodeHookMarks, HOOK_MARK_TYPES, type NodeHookMark } from "../lib/outline-hooks";
import {
  adjacentPlotEdgeIds,
  canvasPlotEdges,
  plotEdgeCreatePayload,
  plotEdgeDeleteTargets,
  PLOT_EDGE_DIM_OPACITY,
  PLOT_EDGE_RELATION_TYPE,
} from "../lib/outline-canvas-edges";
import { skeletonClass } from "../lib/styles";
import { ErrorBanner } from "@/components/ui/error-banner";
import { cn } from "../lib/utils";
import { useProjectStore } from "../stores/project";
import { useUiStore } from "../stores/ui";

const NODE_TYPES: NodeTypes = { chapter: ChapterCard };

const ARIA_LABEL_CONFIG = {
  "controls.ariaLabel": "画布控件",
  "controls.zoomIn.ariaLabel": "放大",
  "controls.zoomOut.ariaLabel": "缩小",
  "controls.fitView.ariaLabel": "适应视图",
} as const;

const FIT_VIEW_OPTIONS = { padding: 0.1, minZoom: CANVAS_MIN_ZOOM, maxZoom: 1 } as const;

const LOD_CLASS: Record<CanvasLodLevel, string> = {
  full: "",
  far: "lod-far",
};

function CanvasViewportController({ bounds }: { bounds: CanvasBounds | null }) {
  const { setViewport } = useReactFlow();
  const width = useStore((state) => state.width);
  const height = useStore((state) => state.height);
  const applied = useRef(false);
  useEffect(() => {
    if (applied.current || width <= 0 || height <= 0) return;
    applied.current = true;
    void setViewport(resolveInitialViewport(bounds, { width, height }));
  }, [bounds, width, height, setViewport]);
  return null;
}

function CanvasLodTracker({ onChange }: { onChange: (zoom: number) => void }) {
  const handleViewportChange = useCallback(
    (viewport: Viewport) => onChange(viewport.zoom),
    [onChange],
  );
  useOnViewportChange({ onChange: handleViewportChange });
  return null;
}

interface CanvasFlowProps {
  projectId: string | null;
  cards: readonly CanvasChapterCard[];
  outline: OutlineTree | null;
  marks: Map<string, NodeHookMark[]> | null;
  readingId: string | null;
  deductionIds: ReadonlySet<string>;
}

function CanvasFlow({ projectId, cards, outline, marks, readingId, deductionIds }: CanvasFlowProps) {
  const [saved, setSaved] = useState<CanvasSavedState>(() => readCanvasState(projectId));
  const initialViewport = useRef(saved.viewport).current;

  const positions = useMemo(() => layoutCanvasChapters(cards, saved.nodes), [cards, saved.nodes]);
  const contentBounds = useMemo(() => canvasContentBounds(positions, cards), [positions, cards]);
  const [lod, setLod] = useState<CanvasLodLevel>(() =>
    canvasLodLevel(initialViewport?.zoom ?? 1),
  );
  const handleLodChange = useCallback((zoom: number) => {
    setLod((current) => {
      const next = canvasLodLevel(zoom);
      return next === current ? current : next;
    });
  }, []);
  const [filter, setFilter] = useState<CanvasFilter>(EMPTY_CANVAS_FILTER);
  const volumeOptions = useMemo(() => canvasVolumeOptions(cards), [cards]);
  const tagOptions = useMemo(() => canvasTagOptions(cards), [cards]);

  const [relations, setRelations] = useState<RelationSummaryItem[] | null>(null);
  const [plotEdgesError, setPlotEdgesError] = useState(false);
  const loadPlotEdges = useCallback(async () => {
    try {
      const res = await listRelations({ relation_type: PLOT_EDGE_RELATION_TYPE, depth: 1 });
      setRelations(res.relations);
      setPlotEdgesError(false);
    } catch {
      setPlotEdgesError(true);
    }
  }, []);
  useEffect(() => {
    void loadPlotEdges();
  }, [loadPlotEdges]);

  const [focusedNodeId, setFocusedNodeId] = useState<string | null>(null);
  const [editingEdgeId, setEditingEdgeId] = useState<string | null>(null);
  const [pendingDeleteIds, setPendingDeleteIds] = useState<string[] | null>(null);

  const visibleChapterIds = useMemo(() => new Set(cards.map((card) => card.id)), [cards]);
  const plotEdges = useMemo(
    () => canvasPlotEdges(relations, visibleChapterIds),
    [relations, visibleChapterIds],
  );
  const { matchedIds, edges: visibleEdges } = useMemo(
    () => applyCanvasFilter(cards, plotEdges, filter),
    [cards, plotEdges, filter],
  );
  const filterActive = isCanvasFilterActive(filter);
  const adjacentEdgeIds = useMemo(
    () => adjacentPlotEdgeIds(visibleEdges, focusedNodeId),
    [visibleEdges, focusedNodeId],
  );

  const flowNodes = useMemo<ChapterCardNode[]>(
    () =>
      cards.map((card) => ({
        id: card.id,
        type: "chapter",
        position: positions[card.id] ?? { x: 0, y: 0 },
        data: {
          card,
          marks: marks?.get(card.id) ?? [],
          reading: card.id === readingId,
          deduction: deductionIds.has(card.id),
          filtered: !matchedIds.has(card.id),
        },
        width: CANVAS_CARD_WIDTH,
        height: canvasCardHeight(card),
        style: { width: CANVAS_CARD_WIDTH, height: canvasCardHeight(card) },
      })),
    [cards, positions, marks, readingId, deductionIds, matchedIds],
  );
  const [nodes, setNodes, onNodesChange] = useNodesState<ChapterCardNode>(flowNodes);
  useEffect(() => {
    setNodes(flowNodes);
  }, [flowNodes, setNodes]);

  const handleNodesChange = useCallback(
    (changes: NodeChange<ChapterCardNode>[]) =>
      onNodesChange(changes.filter((change) => change.type !== "remove")),
    [onNodesChange],
  );

  const flowEdges = useMemo<Edge[]>(
    () =>
      visibleEdges.map((edge) => ({
        id: edge.id,
        source: edge.source,
        target: edge.target,
        label: edge.label === "" ? undefined : edge.label,
        markerEnd: { type: MarkerType.ArrowClosed, width: 12, height: 12 },
        style:
          focusedNodeId === null || adjacentEdgeIds.has(edge.id)
            ? undefined
            : { opacity: PLOT_EDGE_DIM_OPACITY },
      })),
    [visibleEdges, focusedNodeId, adjacentEdgeIds],
  );
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(flowEdges);
  useEffect(() => {
    setEdges(flowEdges);
  }, [flowEdges, setEdges]);

  const handleEdgesChange = useCallback(
    (changes: EdgeChange<Edge>[]) =>
      onEdgesChange(changes.filter((change) => change.type !== "remove")),
    [onEdgesChange],
  );

  const handleConnect = useCallback<OnConnect>(
    (connection) => {
      const payload = plotEdgeCreatePayload(connection.source, connection.target);
      if (payload === null) return;
      void createRelation(payload)
        .then(() => loadPlotEdges())
        .catch((err: unknown) => {
          if (err instanceof ApiError && err.code === "RELATION_EXISTS") {
            useUiStore.getState().showToast("这条连线已存在", "error");
            return;
          }
          useUiStore
            .getState()
            .showToast(err instanceof ApiError ? err.message : "连线失败，请重试", "error");
        });
    },
    [loadPlotEdges],
  );

  const handleEdgesDelete = useCallback(
    (deleted: Edge[]) => {
      const targets = plotEdgeDeleteTargets(
        plotEdges,
        deleted.map((edge) => edge.id),
      );
      if (targets.length === 0) return;
      setPendingDeleteIds(targets.map((target) => target.id));
    },
    [plotEdges],
  );

  async function handleConfirmEdgeDelete(): Promise<void> {
    const targets = plotEdgeDeleteTargets(plotEdges, pendingDeleteIds ?? []);
    const results = await Promise.allSettled(targets.map((edge) => deleteRelation(edge.id)));
    await loadPlotEdges();
    setEditingEdgeId(null);
    const failed = results.filter((result) => result.status === "rejected").length;
    useUiStore
      .getState()
      .showToast(failed === 0 ? "已删除连线" : `有 ${failed} 条连线删除失败，已重新载入`, failed === 0 ? "success" : "error");
  }

  const handleNodeDragStop: OnNodeDrag<ChapterCardNode> = (_event, node) => {
    const next: CanvasSavedState = {
      ...saved,
      nodes: pruneCanvasPositions(cards, { ...saved.nodes, [node.id]: node.position }),
    };
    setSaved(next);
    writeCanvasState(projectId, next);
  };

  function handleMoveEnd(_event: MouseEvent | TouchEvent | null, viewport: Viewport) {
    const next: CanvasSavedState = { ...saved, viewport };
    setSaved(next);
    writeCanvasState(projectId, next);
  }

  const editingRelation =
    editingEdgeId === null ? undefined : relations?.find((relation) => relation.id === editingEdgeId);
  const edgeHeadline =
    editingRelation === undefined
      ? ""
      : [editingRelation.sourceId, editingRelation.targetId]
          .map((id) => {
            const card = cards.find((candidate) => candidate.id === id);
            return card === undefined ? id : `${card.chapterLabel} ${card.title}`;
          })
          .join(" → ");

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {plotEdgesError && (
        <ErrorBanner
          className="m-3 mb-0"
          message="连线加载失败，画布上的连线可能不完整"
          onRetry={() => void loadPlotEdges()}
        />
      )}
      <div className={cn("relative min-h-0 flex-1", LOD_CLASS[lod])}>
        <ReactFlow
          className="h-full w-full"
          nodes={nodes}
          edges={edges}
          nodeTypes={NODE_TYPES}
          onNodesChange={handleNodesChange}
          onEdgesChange={handleEdgesChange}
          onNodeDragStop={handleNodeDragStop}
          onMoveEnd={handleMoveEnd}
          onConnect={handleConnect}
          onEdgesDelete={handleEdgesDelete}
          onEdgeClick={(_event, edge) => setEditingEdgeId(edge.id)}
          onNodeClick={(_event, node) => setFocusedNodeId(node.id)}
          onPaneClick={() => setFocusedNodeId(null)}
          onNodeDoubleClick={(_event, node) => navigate(`#/outline/${node.id}`)}
          deleteKeyCode={["Delete", "Backspace"]}
          defaultViewport={initialViewport}
          fitViewOptions={FIT_VIEW_OPTIONS}
          minZoom={CANVAS_MIN_ZOOM}
          maxZoom={CANVAS_MAX_ZOOM}
          onlyRenderVisibleElements
          zoomOnDoubleClick={false}
          attributionPosition="bottom-left"
          ariaLabelConfig={ARIA_LABEL_CONFIG}
          defaultMarkerColor="var(--xy-edge-stroke-default)"
        >
          {initialViewport === undefined && <CanvasViewportController bounds={contentBounds} />}
          <CanvasLodTracker onChange={handleLodChange} />
          <Background variant={BackgroundVariant.Dots} gap={24} size={1} />
          <Panel position="top-left" className="canvas-toolbar flex flex-col items-start gap-2">
            <CanvasSearchControl outline={outline} onPick={setFocusedNodeId} />
            <CanvasFilterControl
              filter={filter}
              volumeOptions={volumeOptions}
              tagOptions={tagOptions}
              onChange={setFilter}
            />
            <Controls showInteractive={false} />
          </Panel>
          <MiniMap
            position="top-right"
            pannable
            zoomable
            ariaLabel="章节缩略图"
            style={{ width: 160, height: 108 }}
          />
        </ReactFlow>
        {filterActive && matchedIds.size === 0 && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <span className="rounded-md bg-background px-3 py-1.5 text-sm text-muted-foreground">
              没有符合条件的章节
            </span>
          </div>
        )}
      </div>
      {editingRelation !== undefined && (
        <PlotEdgeDrawer
          key={editingRelation.id}
          relation={editingRelation}
          headline={edgeHeadline}
          onSaved={loadPlotEdges}
          onRequestDelete={() => setPendingDeleteIds([editingRelation.id])}
          onClose={() => setEditingEdgeId(null)}
        />
      )}
      {pendingDeleteIds !== null && (
        <ConfirmDialog
          title="删除连线"
          description={`将删除 ${pendingDeleteIds.length} 条连线，删除后无法恢复。`}
          confirmLabel="删除"
          danger
          onConfirm={handleConfirmEdgeDelete}
          onClose={() => setPendingDeleteIds(null)}
        />
      )}
    </div>
  );
}

export default function OutlineCanvas() {
  const outline = useProjectStore((s) => s.outline);
  const outlineError = useProjectStore((s) => s.outlineError);
  const config = useProjectStore((s) => s.config);
  const configLoading = useProjectStore((s) => s.configLoading);
  const projectId = config?.id ?? null;
  const readingId = useProjectStore((s) => s.config?.currentPosition ?? null);
  const deductionNodeIds = useProjectStore((s) => s.config?.deductionNodes);
  const deductionIds = useMemo(() => new Set(deductionNodeIds ?? []), [deductionNodeIds]);
  const { retry: retryOutline } = useOutlineLoader({ withMetadata: true });

  const [hookMarks, setHookMarks] = useState<Map<string, NodeHookMark[]> | null>(null);
  useEffect(() => {
    if (outline === null) {
      setHookMarks(null);
      return;
    }
    let cancelled = false;
    void Promise.all(
      HOOK_MARK_TYPES.map((relationType) =>
        listRelations({ source_type: "outline_node", relation_type: relationType, depth: 1 })
          .then((res) => res.relations)
          .catch(() => []),
      ),
    ).then((groups) => {
      if (cancelled) return;
      setHookMarks(buildNodeHookMarks(groups.flat()));
    });
    return () => {
      cancelled = true;
    };
  }, [outline]);

  const cards = useMemo(() => canvasChapterCards(outline), [outline]);
  const canvasRef = useRef<HTMLElement>(null);
  const noProject = config === null && !configLoading;

  let body;
  if (noProject) {
    body = (
      <div className="flex-1 overflow-y-auto p-6">
        <EmptyState
          padding="sm"
          action={
            <a href="#/" className="text-sm text-muted-foreground underline hover:text-foreground">
              回到首页打开或创建书籍
            </a>
          }
        >
          未打开项目，无法查看大纲画布
        </EmptyState>
      </div>
    );
  } else if (outline === null) {
    body = (
      <div className="flex-1 overflow-y-auto p-6">
        {outlineError === null ? (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-3">
            {Array.from({ length: 12 }, (_, i) => (
              <div key={i} className={cn(skeletonClass, "h-20 rounded-md")} />
            ))}
          </div>
        ) : (
          <ErrorBanner message="大纲加载失败，画布暂不可用" onRetry={retryOutline} />
        )}
      </div>
    );
  } else if (cards.length === 0) {
    body = (
      <div className="flex min-h-0 flex-1 items-center justify-center p-6">
        <EmptyState
          padding="sm"
          action={
            <a href="#/outline" className="text-sm text-muted-foreground underline hover:text-foreground">
              去大纲新建第一卷
            </a>
          }
        >
          画布上还没有章节
        </EmptyState>
      </div>
    );
  } else {
    body = (
      <CanvasFlow
        key={projectId ?? "none"}
        projectId={projectId}
        cards={cards}
        outline={outline}
        marks={hookMarks}
        readingId={readingId}
        deductionIds={deductionIds}
      />
    );
  }

  return (
    <ConfigProvider getPopupContainer={() => canvasRef.current ?? document.body}>
      <section ref={canvasRef} className="-m-6 flex h-[calc(100%+3rem)] min-h-0 overflow-hidden">
        {body}
      </section>
    </ConfigProvider>
  );
}
