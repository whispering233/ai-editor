export interface TagEnterBehavior {
  append: boolean;
  focusIndex: number;
}

export function enterBehavior(values: readonly string[], index: number): TagEnterBehavior | null {
  if (index < 0 || index >= values.length) return null;
  if (index < values.length - 1) return { append: false, focusIndex: index + 1 };
  if (values[index].trim() !== "") return { append: true, focusIndex: values.length };
  return null;
}

export function moveArrayItem(values: readonly string[], from: number, to: number): string[] {
  if (from === to) return [...values];
  if (from < 0 || from >= values.length || to < 0 || to >= values.length) return [...values];
  const next = [...values];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}
