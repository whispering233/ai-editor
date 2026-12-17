import { useState } from "react";
import {
  ENTITY_TYPES,
  RELATION_TYPES,
  ENTITY_TYPE_LABELS,
  type EntityType,
} from "@whispering233/ai-editor-shared";
import { deleteRelation, listRelations, type RelationSummaryItem } from "../../lib/api";
import { errorCodeOf, loadErrorText } from "../../lib/error-messages";
import { useCancellableEffect } from "../../hooks/use-cancellable-effect";
import { relationTypeLabel } from "../../lib/entity-detail";
import { customRelationTypeUsages, relationTypeSelectOptions } from "../../lib/relation-types";
import { ConfirmDialog } from "../outline/dialogs";
import { EditRelationDialog } from "./edit-relation-dialog";
import { EmptyState } from "../ui/empty-state";
import { entityDetailPath } from "../../lib/entity-paths";
import { Button, Input, Select, Skeleton } from "antd";
import { TypeChip } from "@/components/ui/tag-chip";
import { PageDivider } from "@/components/ui/page-header";
import { DeleteOutlined, EditOutlined, SearchOutlined } from "@ant-design/icons";
import { ErrorBanner } from "@/components/ui/error-banner";
import { navigate } from "../../hooks/use-route";
import { useUiStore } from "../../stores/ui";

export const ENDPOINT_TYPE_LABEL: Record<string, string> = {
  ...ENTITY_TYPE_LABELS,
  outline_node: "大纲节点",
};

const ENDPOINT_TYPE_FILTER_OPTIONS = Object.entries(ENDPOINT_TYPE_LABEL).map(([value, label]) => ({
  value,
  label,
}));

export interface RelationFilter {
  sourceType: string;
  targetType: string;
  relationType: string;
  nameQuery: string;
}

export const EMPTY_RELATION_FILTER: RelationFilter = {
  sourceType: "",
  targetType: "",
  relationType: "",
  nameQuery: "",
};

export function filterRelations(
  relations: RelationSummaryItem[],
  filter: RelationFilter,
): RelationSummaryItem[] {
  const q = filter.nameQuery.trim().toLowerCase();
  return relations.filter((r) => {
    if (filter.sourceType !== "" && r.sourceType !== filter.sourceType) {
      return false;
    }
    if (filter.targetType !== "" && r.targetType !== filter.targetType) {
      return false;
    }
    if (filter.relationType !== "" && r.relationType !== filter.relationType) {
      return false;
    }
    if (q) {
      const source = (r.sourceName ?? r.sourceId).toLowerCase();
      const target = (r.targetName ?? r.targetId).toLowerCase();
      if (!source.includes(q) && !target.includes(q)) {
        return false;
      }
    }
    return true;
  });
}

function EndpointBadge({ type }: { type: string }) {
  return <TypeChip className="shrink-0">{ENDPOINT_TYPE_LABEL[type] ?? type}</TypeChip>;
}

export function EndpointLink({ type, id, name }: { type: string; id: string; name?: string }) {
  const label = name ?? id;
  const clickable = (ENTITY_TYPES as readonly string[]).includes(type) || type === "outline_node";
  if (!clickable) {
    return (
      <span className="flex min-w-0 items-center gap-1.5">
        <EndpointBadge type={type} />
        <span className="min-w-0 truncate text-muted-foreground" title={label}>
          {label}
        </span>
      </span>
    );
  }
  const href =
    type === "outline_node" ? `/outline/${id}` : entityDetailPath(type as EntityType, id);
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <EndpointBadge type={type} />
      <button
        type="button"
        onClick={() => navigate(href)}
        title={`打开《${label}》`}
        className="min-w-0 truncate font-medium text-link underline-offset-2 hover:underline"
      >
        {label}
      </button>
    </span>
  );
}

function endpointLabel(r: RelationSummaryItem, side: "source" | "target"): string {
  const name = side === "source" ? r.sourceName : r.targetName;
  const id = side === "source" ? r.sourceId : r.targetId;
  return name ?? id;
}

function FilterSelect({
  ariaLabel,
  label,
  placeholder,
  value,
  options,
  onChange,
}: {
  ariaLabel: string;
  label?: string;
  placeholder: string;
  value: string;
  options: readonly { value: string; label: string }[];
  onChange: (value: string) => void;
}) {
  return (
    <Select
      size="medium"
      value={value === "" ? undefined : value}
      onChange={(next) => onChange(next === undefined ? "" : String(next))}
      aria-label={ariaLabel}
      prefix={
        label === undefined ? undefined : (
          <span className="text-xs text-muted-foreground">{label}</span>
        )
      }
      placeholder={placeholder}
      allowClear
      className="min-w-[140px]"
      options={[...options]}
    />
  );
}

export function RelationsView({
  reloadKey,
  onOpenCreate,
  scope,
}: {
  reloadKey: number;
  onOpenCreate: () => void;
  scope?: { type: string; id: string };
}) {
  const [relations, setRelations] = useState<RelationSummaryItem[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [filter, setFilter] = useState<RelationFilter>(EMPTY_RELATION_FILTER);
  const [deleteTarget, setDeleteTarget] = useState<RelationSummaryItem | null>(null);
  const [editTarget, setEditTarget] = useState<RelationSummaryItem | null>(null);

  useCancellableEffect(
    (isCancelled) => {
      setLoading(true);
      setError(null);
      const query =
        scope !== undefined
          ? { source_type: scope.type, source_id: scope.id, depth: 1 as const }
          : { depth: 1 as const };
      listRelations(query)
        .then((res) => {
          if (!isCancelled()) setRelations(res.relations);
        })
        .catch((err) => {
          if (!isCancelled()) {
            setRelations(null);
            setError(errorCodeOf(err));
          }
        })
        .finally(() => {
          if (!isCancelled()) setLoading(false);
        });
    },
    [reloadKey, tick, scope?.type, scope?.id],
  );

  async function handleDelete() {
    if (!deleteTarget) return;
    await deleteRelation(deleteTarget.id);
    useUiStore.getState().showToast("已删除关系");
    setDeleteTarget(null);
    setTick((t) => t + 1);
  }

  const filtered = relations === null ? [] : filterRelations(relations, filter);
  const relationTypeFilterOptions = relationTypeSelectOptions(
    RELATION_TYPES,
    relations === null ? [] : customRelationTypeUsages(relations),
  );

  return (
    <div>
      {scope === undefined && (
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <div className="w-48">
            <Input
              prefix={<SearchOutlined />}
              allowClear
              value={filter.nameQuery}
              onChange={(e) => setFilter((f) => ({ ...f, nameQuery: e.target.value }))}
              placeholder="搜索源/目标名称…"
            />
          </div>
          <FilterSelect
            ariaLabel="源端点类型过滤"
            label="源"
            placeholder="全部类型"
            value={filter.sourceType}
            onChange={(value) => setFilter((f) => ({ ...f, sourceType: value }))}
            options={ENDPOINT_TYPE_FILTER_OPTIONS}
          />
          <FilterSelect
            ariaLabel="目标端点类型过滤"
            label="目标"
            placeholder="全部类型"
            value={filter.targetType}
            onChange={(value) => setFilter((f) => ({ ...f, targetType: value }))}
            options={ENDPOINT_TYPE_FILTER_OPTIONS}
          />
          <FilterSelect
            ariaLabel="关系类型过滤"
            placeholder="全部关系类型"
            value={filter.relationType}
            onChange={(value) => setFilter((f) => ({ ...f, relationType: value }))}
            options={relationTypeFilterOptions}
          />
          <Button type="primary" className="ml-auto" onClick={onOpenCreate}>
            + 建立关联
          </Button>
        </div>
      )}

      {scope === undefined && <PageDivider className="mb-4" />}

      {error !== null && (
        <ErrorBanner
          className="mb-3"
          message={loadErrorText(error, "关系加载失败，请重试。", true)}
          onRetry={() => setTick((t) => t + 1)}
        />
      )}

      {loading && relations === null && error === null && (
        <div className="rounded-md border border-border p-3">
          <Skeleton active title={false} paragraph={{ rows: 5 }} />
        </div>
      )}

      {!loading && relations !== null && relations.length === 0 && (
        <EmptyState
          padding="sm"
          action={
            <Button type="primary" onClick={onOpenCreate}>
              + 建立关联
            </Button>
          }
        >
          还没有关联，建立一条
        </EmptyState>
      )}
      {!loading && relations !== null && relations.length > 0 && filtered.length === 0 && (
        <EmptyState
          padding="sm"
          action={<Button onClick={() => setFilter(EMPTY_RELATION_FILTER)}>清空过滤</Button>}
        >
          没有匹配的关联
        </EmptyState>
      )}

      {!loading && relations !== null && filtered.length > 0 && (
        <div className="overflow-hidden rounded-md border border-border">
          {scope === undefined && (
            <div className="flex items-center gap-2 border-b border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
              <span className="w-1/4 shrink-0">源</span>
              <span className="w-1/4 shrink-0">关系</span>
              <span className="flex-1">目标</span>
              <span className="w-14 shrink-0" />
            </div>
          )}
          <ul className="divide-y divide-hairline-soft">
            {filtered.map((r) => (
              <li key={r.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                {scope !== undefined ? (
                  <>
                    <TypeChip className="shrink-0 truncate">
                      {relationTypeLabel(r.relationType)} →
                    </TypeChip>
                    <span className="min-w-0 flex-1">
                      <EndpointLink type={r.targetType} id={r.targetId} name={r.targetName} />
                    </span>
                  </>
                ) : (
                  <>
                    <span className="w-1/4 min-w-0 shrink-0">
                      <EndpointLink type={r.sourceType} id={r.sourceId} name={r.sourceName} />
                    </span>
                    <div className="w-1/4 min-w-0 shrink-0">
                      <TypeChip className="max-w-full truncate">
                        {relationTypeLabel(r.relationType)} →
                      </TypeChip>
                    </div>
                    <span className="min-w-0 flex-1">
                      <EndpointLink type={r.targetType} id={r.targetId} name={r.targetName} />
                    </span>
                  </>
                )}
                <Button
                  color="default"
                  variant="text"
                  size="small"
                  aria-label={`编辑关系说明（${endpointLabel(r, "source")} → ${endpointLabel(r, "target")}）`}
                  title="编辑说明"
                  icon={<EditOutlined />}
                  onClick={() => setEditTarget(r)}
                />
                <Button
                  color="danger"
                  variant="text"
                  size="small"
                  aria-label={`删除关系（${endpointLabel(r, "source")} → ${endpointLabel(r, "target")}）`}
                  title="删除（物理删，可重新建立）"
                  icon={<DeleteOutlined />}
                  onClick={() => setDeleteTarget(r)}
                />
              </li>
            ))}
          </ul>
        </div>
      )}

      {editTarget && (
        <EditRelationDialog
          relation={editTarget}
          onSaved={() => setTick((t) => t + 1)}
          onClose={() => setEditTarget(null)}
        />
      )}

      {deleteTarget && (
        <ConfirmDialog
          title="删除关系"
          description={`删除关系「${endpointLabel(deleteTarget, "source")} ${relationTypeLabel(deleteTarget.relationType)} ${endpointLabel(deleteTarget, "target")}」？物理删除不可恢复，可重新建立。`}
          confirmLabel="删除"
          danger
          onConfirm={handleDelete}
          onClose={() => setDeleteTarget(null)}
        />
      )}
    </div>
  );
}
