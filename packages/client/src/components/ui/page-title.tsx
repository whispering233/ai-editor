// 页面标题薄壳：全站页面级标题的**唯一实现**（替换手写 `<h1>` 与裸 `Typography.Title level={4}`）。规格 = DESIGN.md §Typography `page-title`
// （20px / 600 / 行高 1.4）= antd `Typography.Title level={4}`（antd v6 派生值与之同值）。
// ⚠ 标题下边距归零不在本壳内联处理：由 antd 组件 token `Typography.titleMarginBottom: 0` 统一生效（覆盖登记在 `AntdProvider.tsx`）；
// 垂直间距一律由父容器给（mb-* / space-y-*），避免内联 style 与「Tailwind mb-* 压不动 antd margin」而被迫用 `!`。
// ⚠ antd 按 level 决定渲染标签（Title.js: `h${level}`，传 component 会被覆盖），故本壳渲染 <h4>；不要为此改用 h1 视觉档。
import type { ReactNode } from "react";
import { Typography } from "antd";

export interface PageTitleProps {
  children: ReactNode;
  /** 附加类（如详情页标题的 `min-w-0 truncate`） */
  className?: string;
  /** 可编辑标题场景（参考资料详情：点击标题进编辑态） */
  onClick?: () => void;
  /** 与 onClick 配套的提示文案 */
  title?: string;
}

export function PageTitle({ children, className, onClick, title }: PageTitleProps) {
  return (
    <Typography.Title level={4} className={className} onClick={onClick} title={title}>
      {children}
    </Typography.Title>
  );
}
