// 品牌标记 `AppMark`（见 docs/ui/DESIGN.md「app-mark」，全站唯一实现）：书脊 + 三条递减条目线 = 卷 / 章 / 场三层，无外围容器。
// - **色一律 `currentColor`**：文件内不得出现任何字面色值（`design-discipline.test.ts` 的 `hardcoded-color` 守卫覆盖）。
// - **尺寸随字号类**，不做 Filled 变体；落点一处 = 左栏顶部标识，中栏工具栏不承载品牌标记。
import { cn } from "../../lib/utils";

export interface AppMarkProps {
  /** 上下文附加类（外边距 / 对齐由调用点给；`shrink-0` 已默认内置） */
  className?: string;
}

/** 界内品牌标记（描边态）：左栏顶部标识（唯一落点） */
export function AppMark({ className }: AppMarkProps) {
  return (
    <svg
      width={16}
      height={16}
      viewBox="0 0 64 64"
      aria-hidden="true"
      focusable="false"
      className={cn("shrink-0", className)}
    >
      <g fill="none" stroke="currentColor" strokeLinecap="round">
        <path d="M12 10 V54" strokeWidth={7} />
        <path d="M26 18 H55" strokeWidth={6} />
        <path d="M26 32 H44" strokeWidth={6} />
        <path d="M26 46 H35" strokeWidth={6} />
      </g>
    </svg>
  );
}
