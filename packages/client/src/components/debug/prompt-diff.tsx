import { TextDiff } from "../ui/text-diff";

export interface PromptDiffProps {
  builtin: string;
  custom: string;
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