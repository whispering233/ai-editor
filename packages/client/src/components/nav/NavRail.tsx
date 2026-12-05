// 左栏 NavRail（重构，替代原书架树 Sidebar），**形态按当前工作区类型（`kind`）取**：
// 顶部标识（根首页 `#/` 入口）+ [书名按钮（项目概览入口 `#/overview`）] + 一级导航
// （antd Menu）+ [工具区（回收站）] + 底部五入口。项集 / 标识文案 / 是否渲染回收站与书名按钮一律取自
// `./nav-items.tsx` 的 `NAV_RAIL_BY_KIND`（kind → 形态的唯一定义处，见 DESIGN.md §导航与外壳
// 「左栏按工作区类型渲染」）——小说 = 八项 + 回收站 + 书名按钮；练习 = 仅「文风练习」（`#/practice`）、
// 无回收站、无书名按钮（练习工作区没有项目概览页）。
// 书架树/新建/导入/导出/重命名已由书架主页 #/ 承接（1-3/1-3b），
// 会话切换由右栏会话下拉承担——本组件不再持有任何书架数据。
// 无项目打开：书名按钮与业务导航项禁用（引导回顶部「书架」进书架主页，行为平移自旧 TabBar noProject guard）。
// 高亮：路由首段 → Menu key（timepoints 宿主时间轴；**overview 无 Menu 项**——它由书名按钮用选中面表达）；
// 书架路由 #/ 下左栏无选中面（书架自身就是当前页）。
// 主题/色纪律：颜色一律取语义 token 类（bg-background / border-border / bg-accent，均为 index.css 对 antd token 的转发）；
// 禁止内联 style 与硬编码色值（旧版 selected 态用 inline `token.colorPrimaryBg` 已改为 `bg-accent` = `{colors.surface-muted}`）。
// - 底部区「立即备份 / 同步云端 / 设置 / 调试模式 / 主题」五入口同为无边框文字按钮（DESIGN.md §导航与外壳
//   `sidebar`：立即备份与同步云端是动作、形态随底部区，H4 登记例外）；在途 `loading` 防连点，无项目禁用
//   （**设置与调试模式例外**：两者都不依赖已打开的项目，无项目时不禁用）。设置 / 调试模式是页面入口、
//   无选中面（靠页头标题识别当前页）。
//   五入口标签一律 `min-w-0 flex-1 truncate text-left`——antd Button 根是 `inline-flex +
//   justify-content: center`，标签不 grow 时「图标 + 文字」会整组居中（用户反馈：底部区要左对齐）。
// - 「同步云端」= 一键状态机入口（DESIGN.md §备份与云端存档 `sync-cloud-button`）：动作与角标都取
//   `stores/cloud.ts`；角标只在「有未推改动 / 云端有更新 / 冲突」时亮（`unreachable` 明确不亮），
//   状态在「打开项目」与「每次点击」复查，**不轮询**（/status 每次 2-3 次 PROPFIND，云盘有配额）。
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

/** 路由 → 导航高亮 key（详情路由同宿主高亮；timepoints 宿主时间轴；#/ 与 #/overview 均无 Menu 项） */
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
  /** 桌面态像素宽度（flex-basis 覆盖默认）；undefined = 小屏默认百分比布局 */
  width?: number;
  /** 顶行左端让出视口顶带左纽的 48px 槽位（桌面态 = true；小屏无顶带开关） */
  reserveShellToggle?: boolean;
}) {
  const { theme: mode, toggleTheme } = useTheme();
  const config = useProjectStore((s) => s.config);
  const loadError = useProjectStore((s) => s.loadError);
  const showToast = useUiStore((s) => s.showToast);
  const route = useHashRoute();
  /** 立即备份在途（防连点；antd loading 同时拦点击） */
  const [backingUp, setBackingUp] = useState(false);
  /** 云端：状态 / 一键动作 / 角标（store = 唯一状态源，与设置页面板共享） */
  const cloudStatus = useCloudStore((s) => s.status);
  const cloudBusy = useCloudStore((s) => s.busy);
  const syncNow = useCloudStore((s) => s.syncNow);
  const badgeTone = cloudBadgeTone(cloudStatus);
  // 长任务反馈：左栏只有图标/文字按钮，没有可放正文字的位置 ⇒ 已用时进 `title`
  // （不新增浮层、不改布局；阀值之前为 null）
  const backupElapsed = longTaskElapsedLabel(useElapsedSeconds(backingUp));
  const cloudElapsed = longTaskElapsedLabel(useElapsedSeconds(cloudBusy !== null));

  // 「打开项目时那次检查」已上移到 `AppShell`（卡 C）：左栏收起时 NavRail 不挂载，
  // 检查与清空都不能只挂在这里（自动推送会改服务端同步状态，收起左栏时也得能复查）。

  /** 立即备份（无名称 = 纯时间戳文件名 `-m` 段；文案与设置页 BackupSection 对齐） */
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

  /** 无项目：书名按钮 + 业务导航禁用（引导进顶部「书架」，与旧 TabBar noProject guard 行为一致） */
  const noProject = loadError === "NO_PROJECT_OPEN";
  const selectedKey = navKey(route);
  /** 当前在项目概览页（书名按钮用选中面——概览不再占一级导航位） */
  const atOverview = route.segments[0] === "overview";
  // 左栏形态按**当前工作区类型**取（唯一常量表）；未打开项目时 config 为 null，按缺省 novel 形态渲染
  // （导航项全禁用——用户要去根首页挑一个工作区）
  const spec = NAV_RAIL_BY_KIND[resolveWorkspaceKind(config?.kind)];

  /** 离开当前页（设置页有未保存草稿时会先问一句）；已在目标页 = 没事可丢，不问
   *  四个出口（书架标识 / 概览书名按钮 / 一级导航 / 设置）全部经这里，见 DESIGN.md `settings-leave-guard` */
  async function leaveTo(path: string): Promise<void> {
    if (route.path === path) return;
    if (!(await confirmLeave())) return;
    navigate(path);
  }

  const items = spec.items.map((item) => ({
    ...item,
    disabled: noProject,
    // 当前项与项目无关（回收站/概览/大纲等均需项目）——统一禁用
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
      {/* 顶行：书架入口（点击回书架主页）；整栏左纽锚定视口顶带左上角（`ShellPanelToggles`，
          坐标不随栏宽 / 收起态位移），故桌面上本行左端让出 48px 槽位——导航区起点不随收起态跳动 */}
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
            // 修饰键 / 中键 = 交给浏览器开新标签页（不拦，也就不问）
            if (!isPlainLeftClick(e)) return;
            e.preventDefault();
            void leaveTo("/");
          }}
        >
          <AppMark />
          {/* 不挂 `truncate`：合成斜体的墨迹会越出字宽，`overflow: hidden` 会切掉「架」右缘
              （见 DESIGN.md §Typography）——固定标签只需防折行。文案按 kind（书架 / 文风练习） */}
          <span className="whitespace-nowrap text-base italic">{spec.brandLabel}</span>
        </a>
      </div>

      {/* 导航区 */}
      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
        {/* 书名按钮（项目概览入口，旁显当前书名；#/overview 路由高亮为选中面——DESIGN.md menu-item-selected）
            练习工作区没有项目概览页（`WORKSPACE_ENTRY_PATH`），故按 kind 不渲染（否则是死按钮） */}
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
            // 工具区（回收站）只属小说工作区（`spec.trash`）——与创作导航分开（视觉分组，仍为一级项）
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

      {/* 底部：立即备份 + 设置 + 主题切换（三入口与左栏 Menu 项同级——不受 H4「文字按钮带边框」约束） */}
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
        {/* 同步云端（卡 6 一键状态机）：角标 = 状态提示（仅「有未推改动 / 云端有更新 / 冲突」亮） */}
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
        {/* 调试模式（一级页）：提示词属于书（无项目 = 空态）+ 会话上下文；页面本身无项目也可进（同「设置」） */}
        <Button
          color="default" variant="text"
          block
          icon={<BugOutlined />}
          onClick={() => void leaveTo("/debug")}
        >
          {/* 标签 flex-1：antd Button 根为 inline-flex + justify-center，标签不 grow 则「图标+文字」整组居中 */}
          <span className="min-w-0 flex-1 truncate text-left">调试模式</span>
        </Button>
        <Button
          color="default" variant="text"
          block
          icon={mode === "dark" ? <SunOutlined /> : <MoonOutlined />}
          onClick={toggleTheme}
          aria-label="切换主题"
        >
          {/* 标签 flex-1：antd Button 根为 inline-flex + justify-center，标签不 grow 则「图标+文字」整组居中 */}
          <span className="min-w-0 flex-1 truncate text-left">
            {mode === "dark" ? "浅色模式" : "深色模式"}
          </span>
        </Button>
      </div>
    </aside>
  );
}
