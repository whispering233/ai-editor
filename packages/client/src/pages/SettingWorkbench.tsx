import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { ArrowLeftOutlined } from "@ant-design/icons";
import { PanelToggleButton } from "@/components/ui/panel-toggle-button";
import { SettingRail } from "../components/entity/setting-rail";
import { PanelHeader } from "@/components/ui/panel-header";
import { ResizeHandle } from "@/components/ui/resize-handle";
import { EmptyState } from "@/components/ui/empty-state";
import { useMediaQuery } from "../hooks/use-media-query";
import {
  SETTING_RAIL_DEFAULT_WIDTH_CSS,
  useSettingRail,
} from "../hooks/use-setting-rail";
import { useDataRefresh } from "../hooks/use-data-refresh";
import { navigate } from "../hooks/use-route";
import { confirmLeave } from "../lib/leave-guard";
import { isPlainLeftClick } from "../lib/click";
import { cn } from "../lib/utils";
import EntityDetail from "./EntityDetail";
import { useUiStore } from "../stores/ui";

export default function SettingWorkbench({ id }: { id?: string }) {
  const isDesktop = useMediaQuery("(min-width: 1024px)");
  const {
    layout,
    resizing,
    railRef,
    startResize,
    moveResize,
    endResize,
    toggleCollapse,
    toggleDetail,
  } = useSettingRail(isDesktop);
  const [tick, setTick] = useState(0);
  useDataRefresh(() => setTick((t) => t + 1));
  const [detailDirty, setDetailDirty] = useState(false);
  useEffect(() => setDetailDirty(false), [id]);

  const railCollapsed = isDesktop && layout.collapsed;
  const detailHidden = isDesktop && !railCollapsed && layout.detailCollapsed;

  const confirmDiscard = confirmLeave;

  function selectNode(next: string | null) {
    if (next === (id ?? null)) return;
    void confirmDiscard().then((ok) => {
      if (ok) navigate(next === null ? "/setting" : `/setting/${next}`);
    });
  }

  function toggleDetailWithGuard() {
    if (layout.detailCollapsed) {
      toggleDetail();
      return;
    }
    void confirmDiscard().then((ok) => {
      if (ok) toggleDetail();
    });
  }

  const railToggle = isDesktop ? (
    <PanelToggleButton
      side="left"
      collapsed={railCollapsed}
      label="设定树"
      onToggle={toggleCollapse}
    />
  ) : undefined;
  const detailToggle = isDesktop ? (
    <PanelToggleButton
      side="right"
      collapsed={layout.detailCollapsed}
      label="右侧详情"
      onToggle={toggleDetailWithGuard}
    />
  ) : undefined;

  const detail: ReactNode =
    id === undefined ? (
      <section className="flex min-h-0 flex-1 flex-col">
        <PanelHeader
          title="详情"
          leading={railCollapsed ? railToggle : undefined}
          actions={!railCollapsed ? detailToggle : undefined}
          className="-mx-6"
          insetClassName="px-6"
        />
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
          <EmptyState padding="sm">
            {railCollapsed
              ? "从页头左侧展开设定树，选择一个设定查看详情"
              : "从左侧选择一个设定查看详情"}
          </EmptyState>
        </div>
      </section>
    ) : (
      <EntityDetail
        key={`setting:${id}`}
        type="setting"
        id={id}
        leading={railCollapsed ? railToggle : undefined}
        headerActions={!railCollapsed ? detailToggle : undefined}
        compact
        onDirtyChange={setDetailDirty}
        onSaved={() => setTick((t) => t + 1)}
      />
    );

  const showRail = !railCollapsed && (isDesktop || id === undefined);
  const showDetailColumn = !detailHidden && (isDesktop || id !== undefined);

  return (
    <section
      className={cn(
        "-m-6 flex h-[calc(100%+3rem)] min-h-0 overflow-hidden",
        resizing && "select-none",
      )}
    >
      {showRail && (
        <SettingRail
          railRef={railRef}
          nodeId={id ?? null}
          reloadKey={tick}
          onSelect={selectNode}
          onMutated={() => {
            if (!detailDirty) useUiStore.getState().notifyDataChanged();
          }}
          width={
            isDesktop && !detailHidden
              ? layout.width !== null
                ? `${layout.width}px`
                : SETTING_RAIL_DEFAULT_WIDTH_CSS
              : undefined
          }
          className={isDesktop && !detailHidden ? undefined : "w-full border-r-0"}
          leading={!detailHidden ? railToggle : undefined}
          detailCollapsed={isDesktop ? layout.detailCollapsed : undefined}
          onToggleDetail={detailHidden ? toggleDetailWithGuard : undefined}
        />
      )}
      {isDesktop && !railCollapsed && !detailHidden && (
        <ResizeHandle
          label="调整设定树宽度"
          active={resizing}
          onStart={startResize}
          onMove={moveResize}
          onEnd={endResize}
        />
      )}
      {showDetailColumn && (
        <div
          className={cn(
            "flex min-h-0 min-w-0 flex-1 flex-col p-6",
            isDesktop && "pt-0",
          )}
        >
          {!isDesktop && id !== undefined && (
            <a
              href="#/setting"
              onClick={(e) => {
                if (!isPlainLeftClick(e)) return;
                e.preventDefault();
                void confirmDiscard().then((ok) => {
                  if (ok) navigate("/setting");
                });
              }}
              className="flex h-8 shrink-0 items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground"
            >
              <ArrowLeftOutlined className="text-xs" />
              设定树
            </a>
          )}
          {detail}
        </div>
      )}
    </section>
  );
}
