// 表单字段（见 docs/ui/DESIGN.md「field」）：标签在上、控件在下的唯一实现——`id` 必填，调用点必须给控件同一个值（`htmlFor` 没有落点就只是排版标签）。
// 唯一例外是**没有单一可关联输入**的复合控件：传 `id: null`，组件不写 `htmlFor`，判据单源 = `lib/entity-detail.ts` 的 `isLabelableFieldControl`。
// `label` 自带 `mb-1` + **`block`**：`<label>` 默认 inline，inline 上的 `margin-bottom` 不产生间距（漏 `block` 会少 4px）。
// 只服务「标签在上」的表单字段；**不承接字段错误**（`field-error` 仍是唯一实现）；外边距不进组件，由调用点 `className` 传（同 `error-banner`）。
import type { ReactNode } from "react";

export interface FieldProps {
  label: ReactNode;
  /** 控件的 id；`null` = 该控件没有可关联的单一输入（多行标签编辑器 / 多选组等复合形态），
   * 此时不写 `htmlFor`——标签只作视觉分组（判据单源 = `lib/entity-detail.ts` 的 `isLabelableFieldControl`）。 */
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