import { Badge, Button, Menu } from "antd";
import { useState } from "react";
import {
  BookOutlined,
  BugOutlined,
  CloudSyncOutlined,
  MoonOutlined,
  SaveOutlined,
  SettingOutlined,
  SunOutlined,
} from "@ant-design/icons";
import { resolveWorkspaceKind } from "@whispering233/ai-editor-shared";
import { AppMark } from "../brand/app-mark";
import { NAV_RAIL_BY_KIND, TRASH_ITEM } from "./nav-items";
import { ApiError, CLIENT_NETWORK_ERROR, createProjectBackup } from "../../lib/api";
import { isPlainLeftClick } from "../../lib/click";
import { confirmLeave } from "../../lib/leave-guard";
import { cn } from "../../lib/utils";
import { cloudBadgeTone, useCloudStore } from "../../stores/cloud";
import type { Route } from "../../hooks/use-route";
import { navigate, useHashRoute } from "../../hooks/use-route";
import { useTheme } from "../../hooks/use-theme";
import { useElapsedSeconds, longTaskElapsedLabel } from "../../hooks/use-elapsed-seconds";
import { SIDEBAR_MIN_WIDTH } from "../../hooks/use-panels";
import { useProjectStore } from "../../stores/project";
import { useUiStore } from "../../stores/ui";

function navKey(route: Route): string | null {
  const first = route.segments[0];
  if (first === undefined || first === "overview") return null;
  if (first === "timepoints") return "/timeline";
  return `/${first}`;
}

export function NavRail({
  width,
  reserveShellToggle = false,
}: {
  width?: number;
  reserveShellToggle?: boolean;
}) {
  const { theme: mode, toggleTheme } = useTheme();
  const config = useProjectStore((s) => s.config);
  const loadError = useProjectStore((s) => s.loadError);
  const showToast = useUiStore((s) => s.showToast);
  const route = useHashRoute();
  const [backingUp, setBackingUp] = useState(false);
  const cloudStatus = useCloudStore((s) => s.status);
  const cloudBusy = useCloudStore((s) => s.busy);
  const syncNow = useCloudStore((s) => s.syncNow);
  const badgeTone = cloudBadgeTone(cloudStatus);
  const backupElapsed = longTaskElapsedLabel(useElapsedSeconds(backingUp));
  const cloudElapsed = longTaskElapsedLabel(useElapsedSeconds(cloudBusy !== null));

  async function handleBackupNow() {
    if (config === null || backingUp) return;
    setBackingUp(true);
    try {
      await createProjectBackup();
      showToast("已备份");
    } catch (err) {
      showToast(
        err instanceof ApiError && err.code !== CLIENT_NETWORK_ERROR
          ? err.message
          : "无法连接服务，备份失败",
        "error",
      );
    } finally {
      setBackingUp(false);
    }
  }

  const noProject = loadError === "NO_PROJECT_OPEN";
  const selectedKey = navKey(route);
  const atOverview = route.segments[0] === "overview";
  const spec = NAV_RAIL_BY_KIND[resolveWorkspaceKind(config?.kind)];

  async function leaveTo(path: string): Promise<void> {
    if (route.path === path) return;
    if (!(await confirmLeave())) return;
    navigate(path);
  }

  const items = spec.items.map((item) => ({
    ...item,
    disabled: noProject,
  }));

  return (
    <aside
      className="flex min-w-0 flex-col border-r border-border bg-background"
      style={
        width !== undefined
          ? { flex: `0 1 ${width}px`, minWidth: SIDEBAR_MIN_WIDTH }
          : { flex: "1 1 10%" }
      }
    >
      <div
        className={cn(
          "flex h-12 shrink-0 items-center gap-1 border-b border-border pr-2",
          reserveShellToggle ? "pl-12" : "pl-2",
        )}
      >
        <a
          href="#/"
          title="回到书架主页"
          className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-2 py-1.5"
          onClick={(e) => {
            if (!isPlainLeftClick(e)) return;
            e.preventDefault();
            void leaveTo("/");
          }}
        >
          <AppMark />
          <span className="whitespace-nowrap text-base italic">{spec.brandLabel}</span>
        </a>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
        {spec.projectOverview && (
          <Button
            color="default" variant={atOverview ? "filled" : "text"}
            block
            className="mb-1"
            icon={<BookOutlined />}
            disabled={noProject}
            title={noProject ? "先在书架打开一本书" : `打开《${config?.name ?? ""}》概览`}
            onClick={() => void leaveTo("/overview")}
          >
            <span className="min-w-0 flex-1 truncate text-left text-sm">
              {config?.name ?? "概览"}
            </span>
          </Button>
        )}

        <Menu
          mode="inline"
          selectedKeys={selectedKey !== null ? [selectedKey] : []}
          items={[
            ...items,
            ...(spec.trash
              ? [
                  { type: "divider" as const, key: "divider" },
                  { ...TRASH_ITEM, disabled: noProject },
                ]
              : []),
          ]}
          onClick={({ key }) => void leaveTo(key)}
        />
      </div>

      <div className="flex shrink-0 flex-col gap-1 border-t border-border px-2 py-2">
        <Button
          color="default" variant="text"
          block
          icon={<SaveOutlined />}
          disabled={config === null}
          loading={backingUp}
          onClick={() => void handleBackupNow()}
          title={backingUp ? `正在备份…${backupElapsed !== null ? " " + backupElapsed : ""}` : "立即备份"}
        >
          <span className="min-w-0 flex-1 truncate text-left">立即备份</span>
        </Button>
        <Button
          color="default" variant="text"
          block
          icon={<CloudSyncOutlined />}
          disabled={config === null}
          loading={cloudBusy !== null}
          onClick={() => void syncNow()}
          title={
            cloudBusy !== null
              ? `正在同步云端…${cloudElapsed !== null ? " " + cloudElapsed : ""}`
              : "同步云端（推送 / 拉取）"
          }
        >
          <span className="min-w-0 flex-1 truncate text-left">同步云端</span>
          {badgeTone !== null && (
            <Badge
              dot
              color={badgeTone === "error" ? "var(--ant-color-error)" : "var(--ant-color-warning)"}
              className="shrink-0"
            />
          )}
        </Button>
        <Button
          color="default" variant="text"
          block
          icon={<SettingOutlined />}
          onClick={() => void leaveTo("/preferences")}
        >
          <span className="min-w-0 flex-1 truncate text-left">设置</span>
        </Button>
        <Button
          color="default" variant="text"
          block
          icon={<BugOutlined />}
          onClick={() => void leaveTo("/debug")}
        >
          <span className="min-w-0 flex-1 truncate text-left">调试模式</span>
        </Button>
        <Button
          color="default" variant="text"
          block
          icon={mode === "dark" ? <SunOutlined /> : <MoonOutlined />}
          onClick={toggleTheme}
          aria-label="切换主题"
        >
          <span className="min-w-0 flex-1 truncate text-left">
            {mode === "dark" ? "浅色模式" : "深色模式"}
          </span>
        </Button>
      </div>
    </aside>
  );
}
