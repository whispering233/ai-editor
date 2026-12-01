// 推演树 → 选中路径（面包屑）+ 页头起点文案：纯函数，页面只做渲染（不在组件里内联大段派生）。
// 契约 = docs/ui/DESIGN.md `deduction-page`「路径面包屑」/「工作台页头」。
//
// 数据面 = `GET /deduction/sessions/:id` 的 `rounds`（createdAt 升序）：树由 `parentCandidateId` 重建——
// 某轮的 `parentCandidateId` 指向上一轮的某个候选 ⇒ 该轮是那条候选的下游。
// **面包屑只走选中路径**（理由见 docs/api/140-api-deduction.md「只允许改末轮」：非末轮的选中被下游依赖，
// 面包屑不显示未选中的兄弟）：从根轮出发逐轮沿 `selectedCandidateId` 找下游轮，链尾 = 末轮
// （可选中 / 可生成 / 可重跑的那一轮）。
//
// 两条降级（脏数据不让页面白屏，也不让轮次从界面消失）：
// - 根轮缺失（根轮的轮次行被删，子轮的父候选无处可归）：以最早一条轮次当链首
// - 选中链中途断掉（该轮未选 / 选中候选没有下游 / selectedCandidateId 指不到候选）而盘上还有更深的轮次：
//   未到达的轮次按 createdAt 顺序接在链尾，每级 `selected: null`（面包屑显示「未选」）。
//   服务端对这些轮次的操作（select / 重跑）会 400，错误照常呈现——本地不另造校验。
import type {
  DeductionAnchor,
  DeductionCandidate,
  DeductionRound,
  OutlineTree,
} from "@whispering233/ai-editor-shared";
import { findNode, numberOutline } from "./outline-tree";

/** 路径上的一级 = 一轮 + 它被选中的候选 */
export interface DeductionPathLevel {
  round: DeductionRound;
  /** 该轮被选中的候选；`null` = 未选（或 `selectedCandidateId` 已不在候选里 = 断链） */
  selected: DeductionCandidate | null;
}

/** 选中路径（链首 → 链尾） */
export interface DeductionPath {
  /** 空数组 = 还没有轮次 */
  levels: DeductionPathLevel[];
  /** 末轮 id = 链尾轮次；无轮次 → `null` */
  leafRoundId: string | null;
}

function levelOf(round: DeductionRound): DeductionPathLevel {
  const selected =
    round.selectedCandidateId === null
      ? null
      : (round.candidates.find((candidate) => candidate.id === round.selectedCandidateId) ?? null);
  return { round, selected };
}

/**
 * 重建选中路径。`rounds` 须按 createdAt 升序（服务端契约），降级分支按该序接尾。
 */
export function buildDeductionPath(rounds: readonly DeductionRound[]): DeductionPath {
  if (rounds.length === 0) return { levels: [], leafRoundId: null };
  // 父候选 id → 以它为父的下游轮次（`parentCandidateId` 的唯一消费点）
  const childOf = new Map<string, DeductionRound>();
  for (const round of rounds) {
    if (round.parentCandidateId !== null) childOf.set(round.parentCandidateId, round);
  }
  const visited = new Set<string>();
  const levels: DeductionPathLevel[] = [];
  let current: DeductionRound | undefined =
    rounds.find((round) => round.parentCandidateId === null) ?? rounds[0];
  while (current !== undefined && !visited.has(current.id)) {
    visited.add(current.id);
    const level = levelOf(current);
    levels.push(level);
    current = level.selected === null ? undefined : childOf.get(level.selected.id);
  }
  // 降级：接上没走到的轮次（断链 / 孤儿），轮次不得从界面消失
  for (const round of rounds) {
    if (visited.has(round.id)) continue;
    visited.add(round.id);
    levels.push(levelOf(round));
  }
  return { levels, leafRoundId: levels[levels.length - 1]?.round.id ?? null };
}

/**
 * 当前展示的轮次：`roundId` 缺省（末轮）/ 已不在路径上（重跑换掉了轮次、切了推演）→ 末轮。
 * 无轮次 → `null`。
 */
export function viewedPathLevel(
  path: DeductionPath,
  roundId: string | null,
): DeductionPathLevel | null {
  if (roundId !== null) {
    const hit = path.levels.find((level) => level.round.id === roundId);
    if (hit !== undefined) return hit;
  }
  return path.levels[path.levels.length - 1] ?? null;
}

/** 页头元信息行的起点文案 */
export interface DeductionAnchorMeta {
  /** `起点 · 第3章 雪夜出走` / `起点已失效` */
  text: string;
  /** 起点已不可用（元信息行转错误色，生成 / 重跑禁用） */
  broken: boolean;
}

/**
 * 起点文案：`outline` 锚点读大纲树（章号 = `numberOutline` 的展示编号，本页不自算）；
 * 章已软删 / 找不到 → `起点已失效`（历史可回看，不能再生成）。
 * `volume` 锚点读卷号与卷内可见章（空卷 = 卷首），卷已软删 / 找不到 → 同样标失效。
 * `draft` 锚点的章标题在**那份副大纲**里（不在本页数据面，副大纲装载属下一张卡）⇒ 只陈述起点性质。
 */
export function deductionAnchorMeta(
  anchor: DeductionAnchor,
  outline: OutlineTree | null,
): DeductionAnchorMeta {
  if (anchor.kind === "draft") return { text: "起点 · 副大纲生成章", broken: false };
  if (anchor.kind === "volume") {
    const node = findNode(outline?.children ?? [], anchor.volume_id);
    const label = numberOutline(outline).labels.get(anchor.volume_id);
    if (node === null || node.type !== "volume" || label === undefined) {
      return { text: "起点已失效", broken: true };
    }
    const hasChapter = (node.children ?? []).some((chapter) => chapter.deleted !== true);
    return { text: `起点 · ${label} ${hasChapter ? "卷末" : "卷首（暂无章）"}`, broken: false };
  }
  const node = findNode(outline?.children ?? [], anchor.chapter_id);
  const label = numberOutline(outline).labels.get(anchor.chapter_id);
  if (node === null || label === undefined) return { text: "起点已失效", broken: true };
  return { text: `起点 · ${label} ${node.title}`, broken: false };
}