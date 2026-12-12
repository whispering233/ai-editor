import { useProjectStore } from "../stores/project";
import { useUiStore } from "../stores/ui";
import type { OutlineNodeType } from "./api";

export function isCurrentPositionHost(nodeType: OutlineNodeType): boolean {
  return nodeType === "chapter";
}

export async function setCurrentPosition(nodeId: string): Promise<boolean> {
  try {
    await useProjectStore.getState().updateConfig({ current_position: nodeId });
    useUiStore.getState().showToast("已设为阅读进度");
    return true;
  } catch {
    useUiStore.getState().showToast("设置失败：该节点可能已删除，无法设为阅读进度", "error");
    return false;
  }
}
