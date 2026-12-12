import type { DeductionMark } from "@whispering233/ai-editor-shared";
import { useProjectStore } from "../stores/project";
import { useUiStore } from "../stores/ui";
import type { OutlineNodeType } from "./api";

export function isDeductionMarkHost(nodeType: OutlineNodeType): boolean {
  return nodeType === "chapter";
}

export function nextDeductionNodes(current: readonly string[], nodeId: string): string[] {
  return current.includes(nodeId)
    ? current.filter((id) => id !== nodeId)
    : [...current, nodeId];
}

export function toggledDeductionNodes(
  marks: readonly DeductionMark[],
  nodeId: string,
): string[] {
  return nextDeductionNodes(
    marks.map((mark) => mark.nodeId),
    nodeId,
  );
}

export function deductionMenuLabel(marked: boolean): string {
  return marked ? "移出推演边界" : "标记推演边界";
}

export function deductionMarkTitle(mark: DeductionMark, total: number): string {
  const base = `${mark.label}（第${mark.chapterNumber}章）`;
  return total > 1 ? `${base} · 第 ${mark.index} / 共 ${total} 个推演边界` : base;
}

export async function clearDeductionMarks(): Promise<boolean> {
  try {
    await useProjectStore.getState().updateConfig({ deduction_nodes: [] });
    useUiStore.getState().showToast("已清除全部推演边界");
    return true;
  } catch {
    useUiStore.getState().showToast("清除失败，请重试", "error");
    return false;
  }
}

export async function submitDeductionMarks(next: string[]): Promise<boolean> {
  const current = useProjectStore.getState().config?.deductionNodes ?? [];
  try {
    await useProjectStore.getState().updateConfig({ deduction_nodes: next });
    useUiStore
      .getState()
      .showToast(next.length < current.length ? "已移出推演边界" : "已标记推演边界");
    return true;
  } catch {
    useUiStore
      .getState()
      .showToast("标记失败：该节点可能已删除或不可见，无法标记为推演边界", "error");
    return false;
  }
}
