import type { EntityType } from "@whispering233/ai-editor-shared";
import { deleteEntity } from "./api";
import { messageOf } from "./error-messages";
import { useUiStore } from "../stores/ui";

export function trashToast(cascaded: { relations: number; deltas: number }): string {
  const parts: string[] = [];
  if (cascaded.relations > 0) parts.push(`${cascaded.relations} 条关联`);
  if (cascaded.deltas > 0) parts.push(`${cascaded.deltas} 条变更记录`);
  return `已移入回收站，可随时还原${parts.length > 0 ? `（含 ${parts.join("、")}）` : ""}`;
}

export interface DeleteEntityOptions {
  onDeleted?: () => void;
  failureText?: string;
}

export async function runDeleteEntity(
  type: EntityType,
  id: string,
  options: DeleteEntityOptions = {},
): Promise<boolean> {
  try {
    const res = await deleteEntity(type, id);
    useUiStore.getState().showToast(trashToast(res.cascaded));
    options.onDeleted?.();
    return true;
  } catch (err) {
    useUiStore.getState().showToast(messageOf(err, options.failureText ?? "删除失败，请重试"), "error");
    return false;
  }
}
