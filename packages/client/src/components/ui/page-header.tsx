// 页头壳：全站中栏页面头部的**唯一实现**（见 docs/ui/DESIGN.md §Layout「中栏页头结构」）：标题行（`PageTitle`，每页一个）
// + 右侧操作区 → 说明行 → 二级 tab 行 → 控件行 → 分割线 → 调用方内容。
// ⚠ 分割线规则（契约红线，不要各页自画）：末尾画 1px `{colors.hairline}`（= `bg-border`）；控件行由子视图渲染的页
// （设定树 / 关联总览）与设置页传 `divider={false}`——前者在控件行后自放 `<PageDivider />`，后者靠 antd line 型 Tabs
// 自带的 1px 底线；两者仍复用本模块的唯一实现，不另起分割线写法（本模块无法承载 Tabs：它把导航条与内容一起渲染）。
import type { ReactNode } from "react";
import { cn } from "../../lib/utils";
import { PageTitle } from "./page-title";

/** 页头分割线（1px 结构描边；`PageHeader` 内部与「控件行在子视图」的两页共用同一实现） */
export function PageDivider({ className }: { className?: string }) {
  return <div className={cn("h-px w-full shrink-0 bg-border", className)} />;
}

export interface PageHeaderProps {
  /** 页面标题（每页一个；内部套 `PageTitle` 薄壳） */
  title?: ReactNode;
  /** 自绘标题元素（替代 `PageTitle` 薄壳，与 `title` 二选一）——
   * 仅供「标题本身可编辑」的页（参考资料详情：点击进输入框），避免把 `input` 嵌进 `h4` */
  titleNode?: ReactNode;
  /** 标题行最左的前置元素（如写作页卷章栏的收起/展开按钮）；`titleNode` / `title` 之前 */
  leading?: ReactNode;
  /** 标题行右侧操作区（刷新/保存/删除/新建等，靠右对齐） */
  action?: ReactNode;
  /** 说明行（标题行下方；字号/颜色由调用方给，如 `text-sm text-muted-foreground`） */
  description?: ReactNode;
  /** 控件行：左 = 搜索框（恒最左，192px）/筛选，右 = 操作按钮（`ml-auto`） */
  controls?: ReactNode;
  /** 是否画显式分割线（默认画；二级 tab 页传 `false`——tab 条自带底线即分割线） */
  divider?: boolean;
  /** 标题超长截断（详情页/长标题页用） */
  truncateTitle?: boolean;
  /** 页头整体附加类（如 `mt-8`；间距缺省 `mb-4`） */
  className?: string;
}

export function PageHeader({
  title,
  titleNode,
  leading,
  action,
  description,
  controls,
  divider = true,
  truncateTitle,
  className,
}: PageHeaderProps) {
  return (
    <header className={cn("mb-4 flex shrink-0 flex-col", className)}>
      {/* 带 `leading` 时允许换行：标题行宽度不足时操作组落到第二行，标题不被压成 0 宽（2026-11 实测；
          不传 `leading` 的页面保持单行）。 */}
      <div className={cn("flex items-center gap-3", leading !== undefined && "flex-wrap")}>
        {leading !== undefined && <div className="flex shrink-0 items-center">{leading}</div>}
        {titleNode ?? (
          <PageTitle className={cn("min-w-0", truncateTitle && "truncate")}>{title}</PageTitle>
        )}
        {action !== undefined && (
          <div
            className={cn(
              "ml-auto flex items-center gap-2",
              leading !== undefined ? "min-w-0 flex-wrap justify-end" : "shrink-0",
            )}
          >
            {action}
          </div>
        )}
      </div>
      {description !== undefined && <div className="mt-1">{description}</div>}
      {controls !== undefined && (
        <div className="mt-3 flex flex-wrap items-center gap-3">{controls}</div>
      )}
      {divider && (
        <div className="mt-3">
          <PageDivider />
        </div>
      )}
    </header>
  );
}
