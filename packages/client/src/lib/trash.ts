export function restoreEntityToast(relations: number, deltas: number): string {
  const parts: string[] = [];
  if (relations > 0) parts.push(`${relations} 条关系`);
  if (deltas > 0) parts.push(`${deltas} 条变更记录`);
  return parts.length > 0 ? `已还原，连带恢复 ${parts.join("、")}` : "已还原";
}

export function restoreNodeToast(children: number): string {
  return children > 0 ? `已还原（含 ${children} 个子节点）` : "已还原";
}

export function parseAncestorId(message: string): string | null {
  const m = /软删祖先\s+([^\s，,]+)/.exec(message);
  return m?.[1] ?? null;
}
