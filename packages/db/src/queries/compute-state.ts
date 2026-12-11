// 状态计算（computeState）：按**章序前缀**累积 Delta，批量取数 = listDeltasByNodes（一次 IN + 一次 readOutlineFile，取代逐章 O(章数) 次文件读）；章序 = deriveChapterOrder、树路径 = getOutlinePathIds。
// 口径与不变式（字段点分路径、plot_edge 不参与、appliedDeltas 增长）见 docs/design/10-data-model.md §4；端点与 404 映射见 docs/api/50-api-delta.md §POST /api/v1/delta/compute。

import type {
  AppliedDelta,
  AppliedDeltaSkippedChange,
  ComputeStateResult,
  DeltaChange,
  DeltaConflict,
  DeltaRecord,
  OutlineFileTree,
} from "@whispering233/ai-editor-shared";
import type { Db } from "../connection.js";
import { listDeltasByNodes } from "./delta.js";
import { getEntity } from "./entity.js";
import { readFieldPath, writeFieldPath } from "./field-path.js";
import { deriveChapterOrder, type ChapterOrderInfo } from "./outline-ops.js";
import { findOutlineNode, getOutlinePathIds, readOutlineFile } from "../storage/outline.js";

/**
 * 应用单条 change 到 state（四段规则 +）：
 * - `set`：按字段路径写入（顶层直接替换；嵌套路径需逐段命中，未命中 → **跳过 + 冲突标注**）
 * - `update`：字段路径处当前值 === from → 写入 to；否则（不相等 **或路径未命中**）**跳过该 change**——
 * 在 skipped 追加 { index, field, expected: from, actual } 且 conflicts 追加
 * { deltaId, field, expected: from, actual }（继续累积后续 change/delta，不抛 409——
 * 手动编辑 data 不产生 Delta 属正常用户行为；面板结构改名/删叶子使旧路径失效，产生同款冲突）
 * - `add`：state[field] 为数组 → 按 value 追加；非数组**静默跳过**（防御，不标 conflicts——
 * 仅定义 update/set 路径冲突）；**不走点分路径**（数组语义仅顶层字段）
 * - `remove`：state[field] 为数组 → 按值匹配移除**首个**匹配；值不存在静默忽略；
 * 非数组静默跳过；**不走点分路径**
 * 字段约定：add/remove 用 value，set/update 用 to。
 * 防御：非对象 change 静默忽略（changes 列来自 JSON 解析，坏项不打挂整条计算）。
 */
function applyChange(
  state: Record<string, unknown>,
  change: DeltaChange,
  index: number,
  deltaId: string,
  skipped: AppliedDeltaSkippedChange[],
  conflicts: DeltaConflict[],
): void {
  if (change === null || typeof change !== "object") return;
  const { field, op } = change;
  switch (op) {
    case "set": // set：按字段路径写入（嵌套路径未命中 → 跳过 + 冲突标注）
      if (!writeFieldPath(state, field, change.to)) {
        skipped.push({ index, field, expected: change.from, actual: undefined });
        conflicts.push({ deltaId, field, expected: change.from, actual: undefined });
      }
      break;
    case "update": { // update：旧值 → 新值，校验当前值 === from（路径未命中同不走写入 → 冲突）
      const { found, value } = readFieldPath(state, field);
      if (found && value === change.from && writeFieldPath(state, field, change.to)) break;
      const actual = found ? value : undefined;
      skipped.push({ index, field, expected: change.from, actual });
      conflicts.push({ deltaId, field, expected: change.from, actual });
      break;
    }
    case "add": // add：按 value 向数组追加（非数组静默跳过；不走点分路径）
      if (Array.isArray(state[field])) {
        (state[field] as unknown[]).push(change.value);
      }
      break;
    case "remove": // remove：按值匹配移除首个（值不存在静默忽略；非数组静默跳过）
      if (Array.isArray(state[field])) {
        const arr = state[field] as unknown[];
        const idx = arr.findIndex((v) => v === change.value);
        if (idx !== -1) arr.splice(idx, 1);
      }
      break;
  }
}

/**
 * 目标节点 → **进度章序**（0 = 尚未进入任何章：root / 无章的卷）：
 * - `chapter` → 自身章序；
 * - `scene` → 沿路径向上最近的 `chapter` 祖先（严格三层下即其父）；
 * - `volume` → 该卷**最后一个未软删章**（无章 → 0，表示该卷尚无写作进度）；
 * - `root` / 未知 → 0。
 * 防御：节点缺失返回 0（路由层已前置校验存在性，且 getOutlinePathIds 先行抛错）。
 */
function resolveProgressChapterNumber(
  tree: OutlineFileTree,
  path: readonly string[],
  order: readonly ChapterOrderInfo[],
  atNodeId: string,
): number {
  const node = findOutlineNode(tree, atNodeId);
  if (node === undefined) return 0;
  const numberOf = (chapterId: string): number =>
    order.find((c) => c.chapterId === chapterId)?.chapterNumber ?? 0;
  switch (node.type) {
    case "chapter":
      return numberOf(node.id);
    case "scene":
 // 路径 = [root, (vol), (ch), scene]——从末段前一项回溯找章（章直挂 root 时同样命中）
      for (let i = path.length - 2; i >= 0; i--) {
        const ancestor = path[i];
        if (findOutlineNode(tree, ancestor)?.type === "chapter") return numberOf(ancestor);
      }
      return 0; // 防御：无章祖先（严格三层下不可达）
    case "volume": {
      const chapters = (node.children ?? []).filter((c) => c.type === "chapter" && c.deleted !== true);
      const last = chapters[chapters.length - 1];
      return last === undefined ? 0 : numberOf(last.id);
    }
    default:
      return 0; // root：只返回初始值
  }
}

/** 批量 Delta 结果 → 按触发节点分组（组内保持全局 order ASC——listDeltasByNodes 已按 order 升序，同节点内的相对序因此天然正确）。 */
function groupDeltasByNode(deltas: readonly DeltaRecord[]): Map<string, DeltaRecord[]> {
  const byNode = new Map<string, DeltaRecord[]>();
  for (const delta of deltas) {
    const list = byNode.get(delta.nodeId);
    if (list === undefined) byNode.set(delta.nodeId, [delta]);
    else list.push(delta);
  }
  return byNode;
}

/**
 * 计算实体到达指定大纲节点时的累积状态（POST /api/v1/delta/compute）：口径与响应字段见 docs/api/50-api-delta.md §POST /api/v1/delta/compute。
 * atNodeId 缺失由路由层映射 404（本层 `getOutlinePathIds` 抛错），目标实体不存在或已软删返回 **null**（路由层映射 404）。
 */
export function computeState(
  db: Db,
  outlineDir: string,
  input: { targetType: string; targetId: string; atNodeId: string },
): ComputeStateResult | null {
 // 1. 目标实体：不存在或已软删 → null（路由层映射 404 ENTITY_NOT_FOUND）
  const entity = getEntity(db, input.targetId);
  if (entity === null) return null;

 // 2. 树路径（根 → at_node；缺失节点抛错——路由层前置校验后的调用方 bug，不捕获）
  const tree = readOutlineFile(outlineDir);
  const path = getOutlinePathIds(tree, input.atNodeId);

 // 3. state 基座：初始 data 深拷贝（每次计算独立，不污染实体行）
  const state: Record<string, unknown> = structuredClone(entity.data);

  const appliedDeltas: AppliedDelta[] = [];
  const conflicts: DeltaConflict[] = [];

 // 4. 章序前缀（deriveChapterOrder 已是先序升序，filter 保持升序）→ 一次批量取数，
 // 再按（章序 ASC, 章内 order ASC）累积（分组回放，同节点内相对序保持）
  const chapterOrder = deriveChapterOrder(outlineDir);
  const progressChapter = resolveProgressChapterNumber(tree, path, chapterOrder, input.atNodeId);
  const prefixChapters = chapterOrder.filter((c) => c.chapterNumber <= progressChapter);
  const deltasByNode = groupDeltasByNode(
    listDeltasByNodes(db, prefixChapters.map((c) => c.chapterId), outlineDir),
  );
  for (const chapter of prefixChapters) {
    for (const delta of deltasByNode.get(chapter.chapterId) ?? []) {
      if (delta.targetId !== input.targetId) continue; // 只取目标实体的 Delta
      const skipped: AppliedDeltaSkippedChange[] = [];
      const changes = delta.changes;
      for (let i = 0; i < changes.length; i++) {
        applyChange(state, changes[i], i, delta.id, skipped, conflicts);
      }
      const applied: AppliedDelta = {
        nodeId: delta.nodeId,
        description: delta.description,
        changes, // 原样 changes 数组（本模块不修改，可安全共享引用）
      };
      if (skipped.length > 0) applied.skipped = skipped; // 仅该 delta 有跳过时出现
      appliedDeltas.push(applied);
    }
  }

  return {
    targetType: input.targetType,
    targetId: input.targetId,
    atNodeId: input.atNodeId,
    state,
    appliedDeltas,
    conflicts,
  };
}
