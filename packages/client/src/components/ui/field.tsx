// 表单字段（DESIGN.md §Components `field`）：标签在上、控件在下的唯一实现。
//
// 为什么需要它：全仓 `htmlFor` 曾为 0——标签写成 `<p>`，读屏与键盘拿不到「这个输入框叫什么」。
// `id` 必填、且调用点必须给控件同一个值：`htmlFor` 没有落点就只是一个排版标签。
// 唯一例外是**没有单一可关联输入**的复合控件（多行标签编辑器 / 多选组）——那时传 `id: null`，
// 组件不写 `htmlFor`；「能不能关联」的判据单源 = `lib/entity-detail.ts` 的 `isLabelableFieldControl`。
//
// 几何与旧写法**逐像素一致**：容器不带 gap，`label` 自带 `mb-1` + **`block`**（旧 `<p>` 是块级元素；
// `<label>` 默认 inline，inline 上的 `margin-bottom` 不产生间距 ⇐ 漏 `block` 会少 4px）。
// 这样「控件 + 附加元素」的站点（标签建议 `TagSuggest`、字段错误 `FieldError`）不受影响——
// 换成 `flex flex-col gap-1` 会给它们各多出 4px，属于「收口顺手改了观感」。
//
// 约定：
// - 只服务「标签在上」的表单字段；只读详情网格的「label 左置 64px + 二级字色」是另一种形态，不套本组件。
// - **不承接字段错误**：`field-error` 仍是唯一实现，由调用点紧贴控件下方放置——两件事不合并，
//   否则 `field-error`「落点是契约」会被容器吞掉。
// - 外边距不进组件：`mb-*` / `mt-*` 由调用点 `className` 传（同 `error-banner` 的口径）。
import type { ReactNode } from "react";

export interface FieldProps {
  label: ReactNode;
  /**
   * 控件的 id；`null` = 该控件没有可关联的单一输入（多行标签编辑器 / 多选组等复合形态），
   * 此时不写 `htmlFor`——标签只作视觉分组（判据单源 = `lib/entity-detail.ts` 的 `isLabelableFieldControl`）。
   */
  id: string | null;
  /** 只承载外边距（`mb-3` / `mt-2` …） */
  className?: string;
  children: ReactNode;
}

export function Field({ label, id, className, children }: FieldProps) {
  return (
    <div className={className}>
      <label htmlFor={id ?? undefined} className="mb-1 block text-sm font-medium text-foreground">
        {label}
      </label>
      {children}
    </div>
  );
}