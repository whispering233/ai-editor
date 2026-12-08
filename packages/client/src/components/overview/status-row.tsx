// 项目概览页的底部状态行：语言 · 卷 · 章 · 场 · 人物 · 设定 · 地点 · 伏笔 · 最近更新。
// 契约 = `docs/ui/DESIGN.md` §「项目概览页」——它**不在 bento 栅格里**（不占 `col-span`），
// 条目由 `lib/overview.ts` 的 `overviewStatusItems` 派生（计数只来自既有请求，无新增端点）。
export function OverviewStatusRow({ items }: { items: string[] }) {
  return (
    <p className="text-xs tabular-nums text-muted-foreground">{items.join(" · ")}</p>
  );
}
