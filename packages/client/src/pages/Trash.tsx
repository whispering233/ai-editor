import { useState } from "react";
import { ENTITY_TYPE_LABELS, formatRelativeTime } from "@whispering233/ai-editor-shared";
import { Button, Skeleton, Typography } from "antd";
import { PageHeader } from "@/components/ui/page-header";
import { TypeChip, type TypeChipProps } from "@/components/ui/tag-chip";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorBanner } from "@/components/ui/error-banner";
import { DeleteOutlined, RedoOutlined, ReloadOutlined } from "@ant-design/icons";
import { ConfirmDialog } from "../components/outline/dialogs";
import {
  ApiError,
  clearTrash,
  getTrashList,
  purgeOutlineNode,
  purgeTrashEntity,
  restoreOutlineNode,
  restoreTrashEntity,
  type OutlineNodeType,
  type TrashEntity,
  type TrashListRes,
  type TrashOutlineNode,
} from "../lib/api";
import { parseAncestorId, restoreEntityToast, restoreNodeToast } from "../lib/trash";
import { useDataRefresh } from "../hooks/use-data-refresh";
import { useCancellableEffect } from "../hooks/use-cancellable-effect";
import { errorCodeOf, loadErrorText } from "../lib/error-messages";
import { useProjectStore } from "../stores/project";
import { useUiStore } from "../stores/ui";

const NODE_TYPE_LABEL: Record<OutlineNodeType, string> = {
  volume: "卷",
  chapter: "章",
  scene: "场",
};

function TypeBadge({ label, tone }: { label: string; tone?: TypeChipProps["tone"] }) {
  return (
    <TypeChip tone={tone} className="shrink-0">
      {label}
    </TypeChip>
  );
}

function TrashItemActions({
  name, onRestore, onPurge,
}: {
  name: string; onRestore: () => void; onPurge: () => void;
}) {
  return (
    <div className="flex shrink-0 items-center gap-1.5">
      <Button
        color="default" variant="text"
        size="small"
        aria-label={`还原《${name}》`}
        title="还原"
        icon={<RedoOutlined />}
        onClick={onRestore}
      />
      <Button
        color="danger" variant="text"
        size="small"
        aria-label={`彻底删除《${name}》（不可恢复）`}
        title="彻底删除（不可恢复）"
        icon={<DeleteOutlined />}
        onClick={onPurge}
      />
    </div>
  );
}

type PurgeTarget = { kind: "entity"; item: TrashEntity } | { kind: "node"; item: TrashOutlineNode };

export default function Trash() {
  const [data, setData] = useState<TrashListRes | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  useDataRefresh(() => setReloadTick((t) => t + 1));
  const [purgeTarget, setPurgeTarget] = useState<PurgeTarget | null>(null);
  const [clearOpen, setClearOpen] = useState(false);
  const [ancestorConflict, setAncestorConflict] = useState<{
    node: TrashOutlineNode;
    ancestorId: string;
    ancestorName: string;
  } | null>(null);

  useCancellableEffect((isCancelled) => {
    setLoading(true);
    setError(null);
    getTrashList()
      .then((res) => {
        if (!isCancelled()) setData(res);
      })
      .catch((err) => {
        if (!isCancelled()) setError(errorCodeOf(err));
      })
      .finally(() => {
        if (!isCancelled()) setLoading(false);
      });
  }, [reloadTick]);

  async function reload() {
    setReloadTick((t) => t + 1);
  }

  function isGone(err: unknown): boolean {
    return (
      err instanceof ApiError &&
      (err.code === "ENTITY_NOT_FOUND" || err.code === "OUTLINE_NODE_NOT_FOUND")
    );
  }

  async function handleGone(err: unknown): Promise<boolean> {
    if (!isGone(err)) return false;
    useUiStore.getState().showToast("该对象已不存在", "error");
    await reload();
    return true;
  }

  function reportRestoreError(err: unknown) {
    useUiStore
      .getState()
      .showError(errorCodeOf(err), err instanceof ApiError ? err.message : "操作失败，请重试");
  }

  async function handleRestoreEntity(item: TrashEntity) {
    try {
      const res = await restoreTrashEntity(item.type, item.id);
      useUiStore
        .getState()
        .showToast(restoreEntityToast(res.restoredRelations, res.restoredDeltas));
      await reload();
    } catch (err) {
      if (await handleGone(err)) return;
      reportRestoreError(err);
    }
  }

  async function handleRestoreNode(node: TrashOutlineNode) {
    setAncestorConflict(null);
    try {
      const res = await restoreOutlineNode(node.id);
      useUiStore.getState().showToast(restoreNodeToast(res.restoredChildren));
      await reload();
      useProjectStore.getState().loadOutline();
    } catch (err) {
      if (err instanceof ApiError && err.code === "OUTLINE_ANCESTOR_DELETED") {
        const ancestorId = parseAncestorId(err.message);
        if (ancestorId === null) {
          useUiStore
            .getState()
            .showError("OUTLINE_ANCESTOR_DELETED", "上级节点也在回收站，请先还原上级");
          return;
        }
        setAncestorConflict({
          node,
          ancestorId,
          ancestorName: data?.nodes.find((n) => n.id === ancestorId)?.title ?? ancestorId,
        });
        return;
      }
      if (await handleGone(err)) return;
      reportRestoreError(err);
    }
  }

  async function handleRestoreAncestor() {
    const conflict = ancestorConflict;
    if (!conflict) return;
    try {
      await restoreOutlineNode(conflict.ancestorId);
      useProjectStore.getState().loadOutline();
      await handleRestoreNode(conflict.node);
    } catch (err) {
      if (await handleGone(err)) {
        setAncestorConflict(null);
        return;
      }
      reportRestoreError(err);
    }
  }

  async function handlePurgeConfirm() {
    if (!purgeTarget) return;
    try {
      if (purgeTarget.kind === "entity") {
        await purgeTrashEntity(purgeTarget.item.type, purgeTarget.item.id);
      } else {
        await purgeOutlineNode(purgeTarget.item.id);
        useProjectStore.getState().loadOutline();
      }
      useUiStore.getState().showToast("已彻底删除");
      await reload();
    } catch (err) {
      if (await handleGone(err)) return;
      throw err;
    }
  }

  const isEmpty = data !== null && data.entities.length === 0 && data.nodes.length === 0;

  async function handleClearConfirm() {
    await clearTrash();
    useProjectStore.getState().loadOutline();
    await reload();
  }

  return (
    <section>
      <PageHeader
        title="回收站"
        description={
          <p className="text-xs text-muted-foreground">
            软删对象会保留一段时间，可在此还原，或彻底删除（不可恢复）。
          </p>
        }
        action={
          <div className="flex items-center gap-2">
            <Button onClick={() => void reload()} disabled={loading} icon={<ReloadOutlined />}>
              刷新
            </Button>
            <Button
              color="danger" variant="text"
              size="small"
              aria-label="全部清空回收站"
              title="全部清空回收站"
              icon={<DeleteOutlined />}
              disabled={data === null || isEmpty}
              onClick={() => setClearOpen(true)}
            />
          </div>
        }
      />

      {error !== null && (
        <ErrorBanner
          className="mb-3"
          message={loadErrorText(error, "回收站加载失败，请重试。", true)}
          onRetry={() => void reload()}
        />
      )}

      {loading && data === null && error === null && (
        <div className="grid gap-4 md:grid-cols-2">
          {[0, 1].map((col) => (
            <div key={col} className="rounded-md border border-border p-4">
              <Skeleton active title paragraph={{ rows: 3 }} />
            </div>
          ))}
        </div>
      )}

      {!loading && isEmpty && <EmptyState padding="lg">回收站是空的</EmptyState>}

      {data !== null && !isEmpty && (
        <div className="grid items-start gap-4 md:grid-cols-2">
          <div className="overflow-hidden rounded-md border border-border">
            <div className="border-b border-border px-3 py-2">
              <Typography.Text strong>实体 ({data.entities.length})</Typography.Text>
            </div>
            {data.entities.length === 0 ? (
              <EmptyState padding="sm">暂无实体</EmptyState>
            ) : (
              <ul className="divide-y divide-hairline-soft">
                {data.entities.map((item) => (
                  <li key={item.id} className="flex items-center gap-2 px-3 py-2">
                    <TypeBadge label={ENTITY_TYPE_LABELS[item.type]} />
                    <span className="min-w-0 flex-1 truncate text-sm" title={item.name}>
                      <Typography.Text ellipsis>{item.name}</Typography.Text>
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {formatRelativeTime(item.deletedAt)}
                    </span>
                    <TrashItemActions
                      name={item.name}
                      onRestore={() => void handleRestoreEntity(item)}
                      onPurge={() => setPurgeTarget({ kind: "entity", item })}
                    />
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="overflow-hidden rounded-md border border-border">
            <div className="border-b border-border px-3 py-2">
              <Typography.Text strong>大纲节点 ({data.nodes.length})</Typography.Text>
            </div>
            {data.nodes.length === 0 ? (
              <EmptyState padding="sm">暂无节点</EmptyState>
            ) : (
              <ul className="divide-y divide-hairline-soft">
                {data.nodes.map((node) => (
                  <li key={node.id} className="px-3 py-2">
                    <div className="flex items-center gap-2">
                      <TypeBadge
                        label={NODE_TYPE_LABEL[node.type]}
                        tone={node.type === "volume" ? "default" : "soft"}
                      />
                      <span className="min-w-0 flex-1 truncate text-sm" title={node.title}>
                        <Typography.Text ellipsis>{node.title}</Typography.Text>
                      </span>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {formatRelativeTime(node.deletedAt)}
                      </span>
                      <TrashItemActions
                        name={node.title}
                        onRestore={() => void handleRestoreNode(node)}
                        onPurge={() => setPurgeTarget({ kind: "node", item: node })}
                      />
                    </div>
                    {ancestorConflict?.node.id === node.id && (
                      <ErrorBanner
                        className="mt-2 flex-wrap"
                        message={
                          <Typography.Text type="danger">
                            上级节点《{ancestorConflict.ancestorName}》也在回收站，请先还原上级
                          </Typography.Text>
                        }
                        actions={
                          <Button size="small" danger onClick={() => void handleRestoreAncestor()}>
                            还原上级《{ancestorConflict.ancestorName}》
                          </Button>
                        }
                      />
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {purgeTarget && (
        <ConfirmDialog
          title="彻底删除"
          description={
            purgeTarget.kind === "entity"
              ? `将彻底删除《${purgeTarget.item.name}》（${ENTITY_TYPE_LABELS[purgeTarget.item.type]}）及其关联关系、变更记录，不可恢复。`
              : `将彻底删除《${purgeTarget.item.title}》及整棵子树、关联关系、变更记录，不可恢复。`
          }
          confirmLabel="确认彻底删除"
          danger
          onConfirm={handlePurgeConfirm}
          onClose={() => setPurgeTarget(null)}
        />
      )}

      {clearOpen && data !== null && (
        <ConfirmDialog
          title="全部清空回收站"
          description={`将永久删除 ${data.entities.length} 个实体与 ${data.nodes.length} 个大纲节点（含正文、历史、批注与关联），不可恢复。`}
          confirmLabel="确认全部清空"
          danger
          onConfirm={handleClearConfirm}
          onClose={() => setClearOpen(false)}
        />
      )}
    </section>
  );
}
