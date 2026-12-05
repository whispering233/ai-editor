// 「自定义 vs 内置」的差异块（契约 = docs/ui/DESIGN.md `prompt-override` / `text-diff`）
//
// 本文件只是**薄壳**：渲染 / 折叠 / 字符级高亮 / 限高都在通用 `components/ui/text-diff.tsx`；
// 这里只提供提示词场景的文案（「与内置」+「复制内置原文」）。新增对比场景用通用组件，不再复制一份。
import { TextDiff } from "../ui/text-diff";

export interface PromptDiffProps {
  /** 内置原文（旧） */
  builtin: string;
  /** 当前文本（新） */
  custom: string;
  /** 复制内置原文（不传则不渲染该按钮） */
  onCopyBuiltin?: () => void;
  className?: string;
}

export function PromptDiff({ builtin, custom, onCopyBuiltin, className }: PromptDiffProps) {
  return (
    <TextDiff
      oldText={builtin}
      newText={custom}
      ariaLabel="与内置原文的差异"
      identicalText="与内置完全一致"
      copyOld={onCopyBuiltin}
      copyOldLabel="复制内置原文"
      className={className}
    />
  );
}