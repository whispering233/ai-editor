import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { ENTITY_TYPE_LABELS, ENTITY_TYPES, MAX_ENTITY_NAME_CHARS } from "@whispering233/ai-editor-shared";
import type { EntitySummary, EntityType } from "@whispering233/ai-editor-shared";
import { Button, Input, Pagination, Select, Skeleton, Typography } from "antd";
import { SearchOutlined } from "@ant-design/icons";
import { ErrorBanner } from "@/components/ui/error-banner";
import { PageHeader } from "@/components/ui/page-header";
import {
  ApiError,
  CLIENT_NETWORK_ERROR,
  createEntity,
  listEntities,
  type EntityListRes,
} from "../lib/api";
import {
  CREATE_FIRST_FIELD,
  ListableEntityType,
  PAGE_LIMIT,
  SUMMARY_COLUMNS,
  summaryCellText,
} from "../lib/entity-list";
import { entityDetailPath } from "../lib/entity-paths";
import { focusNewItem } from "../lib/new-item-focus";
import { cn } from "../lib/utils";
import { navigate } from "../hooks/use-route";
import { useDataRefresh } from "../hooks/use-data-refresh";
import { useUiStore } from "../stores/ui";
import { CreateRelationDialog } from "../components/entity/create-relation-dialog";
import { RowContextMenu } from "../components/entity/row-context-menu";
import { RelationsView } from "../components/entity/relations-view";
import { SuggestionDatalist, uniqueStrings } from "../components/ui/suggestion-datalist";
import { EmptyState } from "../components/ui/empty-state";
import { SaveError } from "../components/ui/save-error";
import { HIGHLIGHT_CLEAR_MS, SEARCH_DEBOUNCE_MS } from "../lib/ui-timing";

const SORT_OPTIONS: Array<{
  value: string;
  label: string;
  sort: "name" | "created_at";
  order: "asc" | "desc";
}> = [
  { value: "name:asc", label: "名称（A→Z）", sort: "name", order: "asc" },
  { value: "name:desc", label: "名称（Z→A）", sort: "name", order: "desc" },
  { value: "created_at:desc", label: "创建时间（新→旧）", sort: "created_at", order: "desc" },
  { value: "created_at:asc", label: "创建时间（旧→新）", sort: "created_at", order: "asc" },
];

export default function EntityList({ type }: { type: string }) {
  const isRelations = type === "relations";
  const entityType = (ENTITY_TYPES as readonly string[]).includes(type)
    ? (type as ListableEntityType)
    : ("character" as ListableEntityType);
  const viewOwnsToolbar = isRelations;

  const [items, setItems] = useState<EntitySummary[] | null>(null);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [qInput, setQInput] = useState("");
  const [q, setQ] = useState("");
  const [offset, setOffset] = useState(0);
  const [sort, setSort] = useState<"name" | "created_at">("created_at");
  const [order, setOrder] = useState<"asc" | "desc">("desc");
  const [reloadTick, setReloadTick] = useState(0);
  useDataRefresh(() => setReloadTick((t) => t + 1));
  const [createOpen, setCreateOpen] = useState(false);
  const [createName, setCreateName] = useState("");
  const [firstValue, setFirstValue] = useState("");
  const [createError, setCreateError] = useState<string | null>(null);
  const [createSubmitting, setCreateSubmitting] = useState(false);
  const [newItemId, setNewItemId] = useState<string | null>(null);
  const focusedNewItemRef = useRef<string | null>(null);

  useEffect(() => {
    if (newItemId === null || focusedNewItemRef.current === newItemId) return;
    const t = setTimeout(() => {
      if (focusNewItem(`[data-entity-id="${newItemId}"]`)) focusedNewItemRef.current = newItemId;
    }, 0);
    return () => clearTimeout(t);
  }, [newItemId, items]);

  useEffect(() => {
    if (newItemId === null) return;
    const t = setTimeout(() => setNewItemId(null), HIGHLIGHT_CLEAR_MS);
    return () => clearTimeout(t);
  }, [newItemId]);

  const col = SUMMARY_COLUMNS[entityType];
  const firstField = CREATE_FIRST_FIELD[entityType];
  const page = Math.floor(offset / PAGE_LIMIT) + 1;
  const createNameSuggestions = uniqueStrings(items?.map((i) => i.name) ?? []);
  const createFirstSuggestions =
    firstField.key === ""
      ? []
      : firstField.input === "tags"
        ? uniqueStrings(
            (items ?? []).flatMap((i) =>
              Array.isArray(i.summary[firstField.key])
                ? (i.summary[firstField.key] as string[])
                : [],
            ),
          )
        : uniqueStrings(items?.map((i) => String(i.summary[firstField.key] ?? "")) ?? []);

  useEffect(() => {
    setQInput("");
    setQ("");
    setOffset(0);
    setSort("created_at");
    setOrder("desc");
    setItems(null);
    setError(null);
    setCreateOpen(false);
  }, [type]);

  useEffect(() => {
    const t = setTimeout(() => {
      setQ(qInput.trim());
      setOffset(0);
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [qInput]);

  useEffect(() => {
    if (isRelations) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    listEntities(entityType, {
      q: q || undefined,
      offset,
      limit: PAGE_LIMIT,
      sort,
      order,
    })
      .then((res: EntityListRes) => {
        if (!cancelled) {
          setItems(res.items);
          setTotal(res.total);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setItems(null);
          setError(err instanceof ApiError ? err.code : CLIENT_NETWORK_ERROR);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [entityType, q, offset, sort, order, reloadTick, isRelations]);

  function handleSortChange(value: string) {
    const opt = SORT_OPTIONS.find((o) => o.value === value);
    if (!opt) return;
    setSort(opt.sort);
    setOrder(opt.order);
    setOffset(0);
  }

  function openCreateRow() {
    setCreateName("");
    setFirstValue("");
    setCreateError(null);
    setCreateOpen(true);
  }

  function cancelCreateRow() {
    setCreateOpen(false);
    setCreateError(null);
  }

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
      const first = CREATE_FIRST_FIELD[entityType];
      const data: Record<string, unknown> = {};
      if (first.key !== "" && firstValue.trim()) {
        if (first.input === "tags") {
          data[first.key] = firstValue
            .split(/[,，]/)
            .map((s) => s.trim())
            .filter((s) => s !== "");
        } else {
          data[first.key] = firstValue.trim();
        }
      }
      const res = await createEntity(entityType, { name, data });
      useUiStore.getState().showToast(`已创建${ENTITY_TYPE_LABELS[entityType]}《${name}》`);
      setCreateOpen(false);
      setNewItemId(res.id);
      setReloadTick((t) => t + 1);
    } catch (err) {
      setCreateError(err instanceof ApiError ? err.message : "创建失败，请重试");
    } finally {
      setCreateSubmitting(false);
    }
  }

  function clearSearch() {
    setQInput("");
    setQ("");
    setOffset(0);
  }

  const headerControls = viewOwnsToolbar ? undefined : (
    <>
      <div className="w-48">
        <Input
          prefix={<SearchOutlined />}
          allowClear
          value={qInput}
          onChange={(e) => setQInput(e.target.value)}
          placeholder={`搜索${ENTITY_TYPE_LABELS[entityType]}名称…`}
        />
      </div>
      <span className="flex items-center gap-2">
        <Typography.Text type="secondary">排序:</Typography.Text>
        <Select
          value={`${sort}:${order}`}
          onChange={(value) => handleSortChange(String(value))}
          options={SORT_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
          className="min-w-[150px]"
        />
      </span>
      <span className="text-sm text-muted-foreground">共 {total} 个</span>
      <Button type="primary" className="ml-auto" onClick={openCreateRow}>
        + 新建
      </Button>
    </>
  );

  return (
    <section>
      <PageHeader
        title={isRelations ? "关联" : ENTITY_TYPE_LABELS[entityType]}
        className={viewOwnsToolbar ? "mb-3" : undefined}
        divider={!viewOwnsToolbar}
        controls={headerControls}
      />

      {isRelations ? (
        <RelationsView reloadKey={reloadTick} onOpenCreate={() => setCreateOpen(true)} />
      ) : (
        <>

          {createOpen && (
            <form
              id="create-entity-row"
              onSubmit={handleCreate}
              className="mb-3 flex flex-wrap items-center gap-2 rounded-md border border-border bg-card px-3 py-2"
            >
              <Input
                value={createName}
                onChange={(e) => setCreateName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") cancelCreateRow();
                }}
                placeholder="名称"
                maxLength={MAX_ENTITY_NAME_CHARS}
                disabled={createSubmitting}
                autoFocus
                aria-label="名称"
                list={`entity-create-name-${entityType}`}
                style={{ width: 192 }}
              />
              <SuggestionDatalist
                id={`entity-create-name-${entityType}`}
                options={createNameSuggestions}
              />
              {firstField.key !== "" &&
                (firstField.input === "select" ? (
                  <Select
                    size="medium"
                    value={firstValue === "" ? undefined : firstValue}
                    onChange={(value) => setFirstValue(value === undefined ? "" : String(value))}
                    disabled={createSubmitting}
                    aria-label={firstField.label}
                    placeholder={`${firstField.label}（选填）`}
                    allowClear
                    className="min-w-[150px]"
                    options={firstField.options?.map((opt) => ({
                      value: opt,
                      label: summaryCellText(entityType, firstField.key, opt),
                    }))}
                  />
                ) : (
                  <Input
                    value={firstValue}
                    onChange={(e) => setFirstValue(e.target.value)}
                    placeholder={
                      firstField.input === "tags"
                        ? `${firstField.label}（逗号分隔，如：势力,宗门）`
                        : `${firstField.label}（选填）`
                    }
                    disabled={createSubmitting}
                    aria-label={firstField.label}
                    list={`entity-create-first-${entityType}`}
                    style={{ width: firstField.input === "tags" ? 224 : 160 }}
                  />
                ))}
              <SuggestionDatalist
                id={`entity-create-first-${entityType}`}
                options={createFirstSuggestions}
              />
              <div className="ml-auto flex items-center gap-2">
                <Button htmlType="button" onClick={cancelCreateRow} disabled={createSubmitting}>
                  取消
                </Button>
                <Button htmlType="submit" type="primary" loading={createSubmitting}>
                  创建
                </Button>
              </div>
              {createError && <SaveError className="w-full">{createError}</SaveError>}
            </form>
          )}

          {error !== null && (
            <ErrorBanner
              className="mb-3"
              message={
                error === CLIENT_NETWORK_ERROR
                  ? "无法连接服务，请确认 ai-editor 服务已启动。"
                  : "列表加载失败，请重试。"
              }
              onRetry={() => setReloadTick((t) => t + 1)}
            />
          )}

          {loading && items === null && error === null && (
            <div className="rounded-md border border-border p-3">
              <Skeleton active title={false} paragraph={{ rows: 6 }} />
            </div>
          )}

          {!loading && items !== null && items.length === 0 && (
            <EmptyState
              padding="sm"
              className="mt-3"
              action={
                q ? (
                  <Button onClick={clearSearch}>清空搜索</Button>
                ) : (
                  <Button type="primary" onClick={openCreateRow}>
                    + 新建{ENTITY_TYPE_LABELS[entityType]}
                  </Button>
                )
              }
            >
              {q
                ? `没有匹配「${q}」的${ENTITY_TYPE_LABELS[entityType]}`
                : `还没有${ENTITY_TYPE_LABELS[entityType]}，新建一个`}
            </EmptyState>
          )}

          {!loading && items !== null && items.length > 0 && (
            <div className="overflow-hidden rounded-md border border-border">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-border bg-muted/50 text-xs text-muted-foreground/70">
                    <th className="px-3 py-2 font-normal">名称</th>
                    <th className="px-3 py-2 font-normal">{col.label1}</th>
                    {col.key2 && <th className="px-3 py-2 font-normal">{col.label2}</th>}
                    {col.key3 && <th className="px-3 py-2 font-normal">{col.label3}</th>}
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => (
                    <RowContextMenu
                      key={item.id}
                      focus={{ focus_entity_type: entityType, focus_entity_id: item.id }}
                      source={{ type: entityType, id: item.id, name: item.name }}
                      onCreated={() => setReloadTick((t) => t + 1)}
                      trigger={
                        <tr
                          data-entity-id={item.id}
                          tabIndex={-1}
                          className={cn(
                            "cursor-pointer border-b border-border/50 transition-colors last:border-0 hover:bg-muted",
                            item.id === newItemId && "bg-primary/10 ring-1 ring-primary/30 ring-inset",
                          )}
                          onClick={() =>
                            navigate(entityDetailPath(entityType as EntityType, item.id))
                          }
                          title={`打开《${item.name}》`}
                        />
                      }
                    >
                      <td className="max-w-64 truncate px-3 py-2 font-medium text-foreground">
                        {item.name}
                      </td>
                      <td className="max-w-40 truncate px-3 py-2 text-muted-foreground">
                        {summaryCellText(entityType, col.key1, item.summary[col.key1])}
                      </td>
                      {col.key2 && (
                        <td className="max-w-40 truncate px-3 py-2 text-muted-foreground">
                          {summaryCellText(entityType, col.key2, item.summary[col.key2])}
                        </td>
                      )}
                      {col.key3 && (
                        <td
                          className="max-w-40 truncate px-3 py-2 text-muted-foreground"
                          title={
                            typeof item.summary[col.key3] === "string"
                              ? (item.summary[col.key3] as string)
                              : undefined
                          }
                        >
                          {summaryCellText(entityType, col.key3, item.summary[col.key3])}
                        </td>
                      )}
                    </RowContextMenu>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {!loading && items !== null && items.length > 0 && (
            <div className="mt-4 flex justify-center">
              <Pagination
                simple
                current={page}
                total={total}
                pageSize={PAGE_LIMIT}
                disabled={loading}
                onChange={(p) => setOffset((p - 1) * PAGE_LIMIT)}
              />
            </div>
          )}
        </>
      )}

      {isRelations && createOpen && (
        <CreateRelationDialog
          source={null}
          onCreated={() => setReloadTick((t) => t + 1)}
          onClose={() => setCreateOpen(false)}
        />
      )}
    </section>
  );
}
