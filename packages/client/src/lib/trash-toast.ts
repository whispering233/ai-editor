export function trashToast(cascaded: { relations: number; deltas: number }): string {
  const parts: string[] = [];
  if (cascaded.relations > 0) parts.push(`${cascaded.relations} 条关联`);
  if (cascaded.deltas > 0) parts.push(`${cascaded.deltas} 条变更记录`);
  return `已移入回收站，可随时还原${parts.length > 0 ? `（含 ${parts.join("、")}）` : ""}`;
}
