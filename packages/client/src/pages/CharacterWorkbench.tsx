import { useEffect, useRef, useState } from "react";
import { ArrowLeftOutlined } from "@ant-design/icons";
import { Button } from "antd";
import { CharacterRail } from "../components/character/character-rail";
import { CharacterDetail } from "../components/character/character-detail";
import { CreateCharacterDialog } from "../components/character/create-character-dialog";
import { EmptyState } from "../components/ui/empty-state";
import { useDataRefresh } from "../hooks/use-data-refresh";
import { useCancellableEffect } from "../hooks/use-cancellable-effect";
import { useMediaQuery } from "../hooks/use-media-query";
import { navigate } from "../hooks/use-route";
import { CLIENT_NETWORK_ERROR, listEntities } from "../lib/api";
import { errorCodeOf } from "../lib/error-messages";
import {
  RAIL_DEFAULT_SORT,
  RAIL_LIMIT,
  railOverflowHint,
  resolveListRouteSelection,
  resolveRailSort,
  toRailItems,
  type CharacterRailItem,
} from "../lib/character-workbench";
import { entityDetailPath, entityListPath } from "../lib/entity-paths";
import { confirmLeave } from "../lib/leave-guard";
import { SEARCH_DEBOUNCE_MS } from "../lib/ui-timing";

const LIST_ROUTE = entityListPath("character");

function railErrorText(code: string): string {
  return code === CLIENT_NETWORK_ERROR ? "无法连接服务，请重试" : "人物列表加载失败，请重试";
}

export default function CharacterWorkbench({ id }: { id?: string }) {
  const isDesktop = useMediaQuery("(min-width: 1024px)");

  const [items, setItems] = useState<CharacterRailItem[] | null>(null);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [qInput, setQInput] = useState("");
  const [q, setQ] = useState("");
  const [sortValue, setSortValue] = useState<string>(RAIL_DEFAULT_SORT);
  const [reloadTick, setReloadTick] = useState(0);
  const [createOpen, setCreateOpen] = useState(false);

  const previousIdRef = useRef<string | null>(null);
  const previousItemsRef = useRef<CharacterRailItem[]>([]);
  const idRef = useRef<string | undefined>(id);
  idRef.current = id;
  const isDesktopRef = useRef(isDesktop);
  isDesktopRef.current = isDesktop;

  const prevIdPropRef = useRef<string | undefined>(id);
  useEffect(() => {
    const prev = prevIdPropRef.current;
    prevIdPropRef.current = id;
    if (id !== undefined) {
      previousIdRef.current = id;
      return;
    }
    if (prev !== undefined) setReloadTick((t) => t + 1);
  }, [id]);

  useEffect(() => {
    const timer = setTimeout(() => setQ(qInput.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [qInput]);

  const { sort, order } = resolveRailSort(sortValue);

  useCancellableEffect((isCancelled) => {
    const preItems = previousItemsRef.current;
    setLoading(true);
    setError(null);
    listEntities("character", { q: q || undefined, limit: RAIL_LIMIT, sort, order })
      .then((res) => {
        if (isCancelled()) return;
        const railItems = toRailItems(res.items);
        previousItemsRef.current = railItems;
        setItems(railItems);
        setTotal(res.total);
        if (idRef.current !== undefined || !isDesktopRef.current) return;
        const next = resolveListRouteSelection({
          items: railItems,
          previousId: previousIdRef.current,
          previousItems: preItems,
        });
        if (next !== null) navigate(entityDetailPath("character", next));
      })
      .catch((err: unknown) => {
        if (isCancelled()) return;
        setItems(null);
        setError(railErrorText(errorCodeOf(err)));
      })
      .finally(() => {
        if (!isCancelled()) setLoading(false);
      });
  }, [q, sort, order, reloadTick]);

  useDataRefresh(() => setReloadTick((t) => t + 1));

  const railItems = items ?? [];
  const selectedId = id ?? null;

  function selectCharacter(nextId: string) {
    if (nextId === (id ?? null)) return;
    void confirmLeave().then((ok) => {
      if (ok) navigate(entityDetailPath("character", nextId));
    });
  }

  function backToList() {
    void confirmLeave().then((ok) => {
      if (ok) navigate(LIST_ROUTE);
    });
  }

  function openCreate() {
    void confirmLeave().then((ok) => {
      if (ok) setCreateOpen(true);
    });
  }

  const rail = (
    <CharacterRail
      className={isDesktop ? undefined : "w-full border-r-0"}
      items={railItems}
      selectedId={selectedId}
      loading={loading}
      error={error}
      qInput={qInput}
      onQInputChange={setQInput}
      sortValue={sortValue}
      onSortChange={setSortValue}
      overflowHint={railOverflowHint(total, railItems.length)}
      onSelect={selectCharacter}
      onRetry={() => setReloadTick((t) => t + 1)}
      headerExtra={
        <Button type="primary" size="small" onClick={openCreate}>
          + 新建
        </Button>
      }
      emptyAction={<Button onClick={openCreate}>新建人物</Button>}
    />
  );

  const showRail = isDesktop || id === undefined;
  const showDetail = isDesktop || id !== undefined;

  return (
    <section className="-m-6 flex h-[calc(100%+3rem)] min-h-0 overflow-hidden">
      {showRail && rail}
      {showDetail && (
        <div className="flex min-w-0 flex-1 flex-col">
          {!isDesktop && id !== undefined && (
            <div className="flex shrink-0 items-center border-b border-border px-2 py-1">
              <Button
                color="default"
                variant="text"
                size="small"
                icon={<ArrowLeftOutlined />}
                onClick={backToList}
              >
                人物列表
              </Button>
            </div>
          )}
          <div className="min-h-0 flex-1 overflow-y-auto p-6">
            {id !== undefined ? (
              <CharacterDetail
                key={`character:${id}`}
                id={id}
                onSaved={() => setReloadTick((t) => t + 1)}
              />
            ) : items !== null && items.length === 0 && error === null ? (
              q.trim() === "" ? (
                <EmptyState
                  action={
                    <Button type="primary" onClick={openCreate}>
                      新建第一个角色
                    </Button>
                  }
                >
                  还没有人物
                </EmptyState>
              ) : (
                <EmptyState>没有匹配的人物——换个关键词试试</EmptyState>
              )
            ) : null}
          </div>
        </div>
      )}

      <CreateCharacterDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={(newId) => {
          setReloadTick((t) => t + 1);
          navigate(entityDetailPath("character", newId));
        }}
      />
    </section>
  );
}
