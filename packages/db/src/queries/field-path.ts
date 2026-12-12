import { isRecord } from "@whispering233/ai-editor-shared";

type FieldLocation =
  | { kind: "key"; container: Record<string, unknown>; key: string }
  | { kind: "node-value"; node: Record<string, unknown> };

export interface FieldPathResolution {
  found: boolean;
  value: unknown;
}

function matchNodeByName(nodes: readonly unknown[], name: string): Record<string, unknown> | null {
  for (const item of nodes) {
    if (isRecord(item) && item.name === name) return item;
  }
  return null;
}

function hasChildren(node: Record<string, unknown>): boolean {
  const children = node.children;
  return Array.isArray(children) && children.length > 0;
}

function locateFieldPath(state: Record<string, unknown>, field: string): FieldLocation | null {
  if (Object.hasOwn(state, field)) return { kind: "key", container: state, key: field };
  if (!field.includes(".")) return { kind: "key", container: state, key: field };

  const segments = field.split(".");
  let container: unknown = state;
  for (let i = 0; i < segments.length; i++) {
    const segment = segments[i];
    const isLast = i === segments.length - 1;

    if (Array.isArray(container)) {
      const node = matchNodeByName(container, segment);
      if (node === null) return null;
      if (isLast) {
        return hasChildren(node) ? null : { kind: "node-value", node };
      }
      if (!hasChildren(node)) return null;
      container = node.children;
      continue;
    }

    if (isRecord(container)) {
      if (!Object.hasOwn(container, segment)) return null;
      if (isLast) return { kind: "key", container, key: segment };
      container = container[segment];
      continue;
    }

    return null;
  }
  return null;
}

export function readFieldPath(state: Record<string, unknown>, field: string): FieldPathResolution {
  const location = locateFieldPath(state, field);
  if (location === null) return { found: false, value: undefined };
  const value = location.kind === "key" ? location.container[location.key] : location.node.value;
  return { found: true, value };
}

function writeLocated(location: FieldLocation, value: unknown): void {
  if (location.kind === "key") {
    location.container[location.key] = value;
    return;
  }
  location.node.value = value;
}

export function writeFieldPath(
  state: Record<string, unknown>,
  field: string,
  value: unknown,
): boolean {
  const location = locateFieldPath(state, field);
  if (location === null) return false;
  writeLocated(location, value);
  return true;
}
