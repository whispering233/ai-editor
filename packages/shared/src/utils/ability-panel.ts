import type { AbilityPanelLeaf, AbilityPanelNode } from "../types/ability-panel.js";

type AbilityPanelValue = string | number;

export const ABILITY_PANEL_DATA_KEY = "ability_panel";

export function abilityPanelFieldPath(pathOrLeaf: string | AbilityPanelLeaf): string {
  const path = typeof pathOrLeaf === "string" ? pathOrLeaf : pathOrLeaf.path;
  return `${ABILITY_PANEL_DATA_KEY}.${path}`;
}

const ABILITY_NUMBER_PATTERN = /^-?\d+(?:\.\d+)?$/;

export function isAbilityBranch(node: AbilityPanelNode): boolean {
  return Array.isArray(node.children) && node.children.length > 0;
}

export function parseAbilityPanel(value: unknown): AbilityPanelNode[] {
  if (!Array.isArray(value)) return [];
  return parseAbilityNodes(value);
}

export function panelLeafPaths(panel: unknown): AbilityPanelLeaf[] {
  const out: AbilityPanelLeaf[] = [];
  collectLeaves(parseAbilityPanel(panel), "", out);
  return out;
}

export function panelTopLevelNames(panel: unknown): string[] {
  return parseAbilityPanel(panel).map((node) => node.name);
}

export function cloneAbilityPanel(panel: unknown): AbilityPanelNode[] {
  return parseAbilityPanel(panel).map(cloneAbilityNode);
}

export function coerceAbilityValue(raw: string): AbilityPanelValue | undefined {
  const trimmed = raw.trim();
  if (trimmed === "") return undefined;
  if (!ABILITY_NUMBER_PATTERN.test(trimmed)) return trimmed;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : trimmed;
}

function collectLeaves(
  nodes: readonly AbilityPanelNode[],
  prefix: string,
  out: AbilityPanelLeaf[],
): void {
  for (const node of nodes) {
    const path = prefix === "" ? node.name : `${prefix}.${node.name}`;
    if (isAbilityBranch(node)) {
      collectLeaves(node.children ?? [], path, out);
      continue;
    }
    out.push(node.value === undefined ? { path, name: node.name } : { path, name: node.name, value: node.value });
  }
}

function cloneAbilityNode(node: AbilityPanelNode): AbilityPanelNode {
  const children = node.children;
  if (Array.isArray(children) && children.length > 0) {
    return { name: node.name, children: cloneAbilityPanel(children) };
  }
  return node.value === undefined ? { name: node.name } : { name: node.name, value: node.value };
}

function parseAbilityNode(raw: unknown): AbilityPanelNode | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const name = record.name;
  if (typeof name !== "string" || name.trim() === "") return null;

  const children = Array.isArray(record.children) ? parseAbilityNodes(record.children) : [];
  if (children.length > 0) return { name, children };

  const value = normalizeAbilityValue(record.value);
  return value === undefined ? { name } : { name, value };
}

function parseAbilityNodes(raw: readonly unknown[]): AbilityPanelNode[] {
  const out: AbilityPanelNode[] = [];
  for (const item of raw) {
    const node = parseAbilityNode(item);
    if (node !== null) out.push(node);
  }
  return out;
}

function normalizeAbilityValue(raw: unknown): AbilityPanelValue | undefined {
  if (typeof raw === "string") return raw;
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  return undefined;
}
