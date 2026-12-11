// 徽标 chip 的两个形态（见 docs/ui/DESIGN.md「tag」/「type-badge」，全站各自唯一实现）：`TagChip` = **用户标签**（`data.tags`，tint 五色底 + 墨字）/
// `TypeChip` = **类型 / 分类徽标**（浅底 + 1px 描边 + 随主题翻转的墨字）；边框两档 = 默认红褐 与 `soft` 软灰（章 / 场，表达「下一级」）。
// 准入规则（别再扩散）：tint **只给用户标签**——枚举类型是「结构」不是用户数据，逐个发彩色会让「彩色 = 这是标签」的信号失效。
// 为什么不用 antd `Tag`：它的底色由组件 token 统一派发，要上 tint 只能用 preset 色名或内联色值（两者全站禁止）；
// antd `Tag` 仅保留给「带交互的元信息 chip」（如会话 focus 小条的 closable 标签）。
import type { ReactNode } from "react";
import { tagTintClass } from "../../lib/tag-tint";
import { cn } from "../../lib/utils";

/** 两形态共用的形状类（同尺寸同字号，只差底色/字色——类型徽标与标签并排时基线一致） */
const CHIP_BASE = "inline-flex items-center rounded-sm px-1 py-0.5 text-xs whitespace-nowrap";

export interface TagChipProps {
  children: ReactNode;
  /** 取色 key（可选）：children 非单个字符串时（数组/富内容，如「关系类型 →」）必须显式给，
   * 否则会退化为首色——同一类 chip 全一个色，等于没上色（实测：关系类型列恒 peach） */
  label?: string;
  /** 上下文附加类（截断 `max-w-full truncate` / 伸缩 `shrink-0` / 外边距由调用点给） */
  className?: string;
  /** hover 提示（截断场景给完整文案） */
  title?: string;
}

/** 用户标签 chip（tint 六色底 + 墨字）：**只给 `data.tags` 元素**，枚举类型请用 `TypeChip` */
export function TagChip({ children, label: labelProp, className, title }: TagChipProps) {
  // 取色 key：显式 label 优先，其次单个字符串 children；都没有 → 空串（回落首色，不抛错）
  const label = labelProp ?? (typeof children === "string" ? children : "");
  return (
    <span title={title} className={cn(CHIP_BASE, "text-foreground", tagTintClass(label), className)}>
      {children}
    </span>
  );
}

export interface TypeChipProps {
  children: ReactNode;
  /** 上下文附加类（截断 / 伸缩 / 外边距由调用点给） */
  className?: string;
  /** hover 提示（完整语义；如推演边界的「边界起点（第3章）」——徽标文案本身是缩写） */
  title?: string;
  /** 边框档（DESIGN.md §Colors `type-badge`「大纲层级双档」）：`default` = 红褐（卷 / 状态徽标 /
   * 其它枚举类型），`soft` = 软灰（章 / 场——表达「下一级」，不是禁用）。**只给大纲层级徽标用** */
  tone?: "default" | "soft";
}

/** 两档边框类（同属性互斥，调用点按层级选一个——不并存两条边框类） */
const TYPE_CHIP_BORDER_CLASS: Record<NonNullable<TypeChipProps["tone"]>, string> = {
  default: "border-type-badge-border",
  soft: "border-type-badge-border-soft",
};

/** 类型/分类徽标（**描边式**：浅底 + 1px 边框 + 随主题翻转的墨字——强调靠轮廓）：
 * 卷/章/场、实体类型、端点类型、关系类型、回收站类型 */
export function TypeChip({ children, className, title, tone = "default" }: TypeChipProps) {
  return (
    <span
      title={title}
      className={cn(
        CHIP_BASE,
        "border bg-accent text-foreground",
        TYPE_CHIP_BORDER_CLASS[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}
