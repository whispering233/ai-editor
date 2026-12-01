// 提升的结果面（纯函数）：契约 = DESIGN.md `deduction-page`「提升的反馈」+ `docs/api/140-api-deduction.md`
// 「POST /deduction/drafts/:id/promote」。
//
// 数据来源只有两处，**不拼凑**：
// - 链清单 = promote 响应的 `promoted[]`（`draftId` / `name` / `createdNodeIds` / `volumeId`，顺序 = 链首 → 本 draft）；
// - 章标题 = 同一响应的 `nodes`（落地后的节点投影，`id` → `title`）。
//
// 唯一不在响应里的是**章号与卷名**：`createdNodeIds` 只给 id，编号属于大纲树的展示派生
//（`numberOutline`，单源 = lib/outline-tree）⇒ 提升成功后重新拉一次大纲树，按 id 取「第N章」与卷标题。
// **不拿 id 拼标题**，也不在前端复刻服务端的插入位置计算。
import type { DeductionPromoteRes, OutlineTree } from "@whispering233/ai-editor-shared";
import { ApiError } from "./api";
import { findNode, numberOutline } from "./outline-tree";

/** 结果条里的一章（落地序；`label` = 大纲编号，树里还没这一章时为 `null`） */
export interface PromoteResultChapter {
  /** 落地章 id（= 大纲节点 id，行点击跳 `#/outline/:id`） */
  id: string;
  /** 展示编号（如「第3章」）；大纲树里查不到 ⇒ `null`（只显示标题，不编造编号） */
  label: string | null;
  /** 章标题（来自 promote 响应的 `nodes` 投影） */
  title: string;
}

/** 一段被落地的副大纲（`promoted[]` 的一项） */
export interface PromoteResultSegment {
  draftId: string;
  /** 副大纲名（链清单每段一行的左半） */
  name: string;
  /** 这一段落地了几章（= `createdNodeIds` 的有效条数） */
  chapterCount: number;
  chapters: PromoteResultChapter[];
}

/** 结果条视图（容器按 `promote 响应 + 大纲树` 派生，树重拉后自动跟着更新） */
export interface PromoteResultView {
  /** 从链首到本 draft（响应顺序原样保留；单段 = 没连带提升上游） */
  segments: PromoteResultSegment[];
  /** 落地卷名（卷节点标题；树里查不到 / 无卷 ⇒ `null`） */
  volumeTitle: string | null;
  /** 全部落地章（链序拼接，结果条的主清单） */
  chapters: PromoteResultChapter[];
}

/** 章标题取法：响应 `nodes` → 大纲树兜底（两者都缺 = 空串，编号仍在则行仍可点） */
function chapterTitleOf(
  nodeTitles: ReadonlyMap<string, string>,
  tree: OutlineTree | null,
  id: string,
): string {
  const fromResponse = nodeTitles.get(id);
  if (fromResponse !== undefined) return fromResponse;
  return findNode(tree?.children ?? [], id)?.title ?? "";
}

/**
 * 结果条视图：`promoted[]` 的链序 + `nodes` 的标题 + 大纲树的编号 / 卷名。
 * `alreadyPromoted` **不影响渲染**——同一个动作重复点，结果必须一致地展示（幂等不是错误）。
 */
export function promoteResultView(
  res: DeductionPromoteRes,
  tree: OutlineTree | null,
): PromoteResultView {
  const nodeTitles = new Map(res.nodes.map((node) => [node.id, node.title]));
  const labels = numberOutline(tree).labels;
  const chapterOf = (id: string): PromoteResultChapter => ({
    id,
    label: labels.get(id) ?? null,
    title: chapterTitleOf(nodeTitles, tree, id),
  });
  const segments: PromoteResultSegment[] = res.promoted.map((entry) => {
    const chapters = entry.createdNodeIds.map(chapterOf);
    return {
      draftId: entry.draftId,
      name: entry.name,
      chapterCount: chapters.length,
      chapters,
    };
  });
  // v1 不跨卷（140 文档）：整条链落在同一个卷，卷名取链首那段给的 `volumeId`
  const volumeId = res.promoted[0]?.volumeId ?? "";
  return {
    segments,
    volumeTitle:
      volumeId === "" ? null : (findNode(tree?.children ?? [], volumeId)?.title ?? null),
    chapters: segments.flatMap((segment) => segment.chapters),
  };
}

/** 提升失败的展示形态：`anchor` / `ancestor` = 起点的结构性问题（指路大纲页），`other` = 可重试 */
export interface PromoteFailure {
  kind: "anchor" | "ancestor" | "other";
  message: string;
}

/**
 * 失败归一（文案给人话，不把错误码抛给用户）：
 * - `DEDUCTION_ANCHOR_BROKEN`（400）= 链上任一环锚点解析失败（上游副大纲已删 / 起点章或卷已 purge）；
 * - `OUTLINE_ANCESTOR_DELETED`（409）= 起点所在卷已在回收站；
 * - 其余（网络 / 500 / 其它码）= 透传服务端 message，给重试按钮。
 */
export function promoteFailure(err: unknown): PromoteFailure {
  if (err instanceof ApiError) {
    if (err.code === "DEDUCTION_ANCHOR_BROKEN") {
      return { kind: "anchor", message: "起点已失效：副大纲或起点章 / 卷已被彻底删除" };
    }
    if (err.code === "OUTLINE_ANCESTOR_DELETED") {
      return { kind: "ancestor", message: "起点所在卷已在回收站" };
    }
    return { kind: "other", message: err.message };
  }
  return { kind: "other", message: "提升失败，请重试" };
}

/**
 * 提升按钮的二次确认（`ui.confirm`）：必须说清是**纯追加**（不删任何既有章），
 * 否则用户会以为「提升 = 用副大纲替换主大纲」。
 */
export const PROMOTE_CONFIRM = {
  title: "提升为主大纲？",
  description:
    "会从起点之后追加这份副大纲的章，不删除任何既有章节；提升后这份副大纲冻结为只读。",
} as const;

/**
 * 提升不可点的理由（`null` = 可点）：按钮 `title` 直接给这句。
 * **不含在途**——在途由 `loading` 表达（antd 的 loading 已阻断重复点击，不再叠一层 `disabled`）。
 */
export function promoteBlockedReason(input: {
  /** 详情已到（未到时不给发请求的入口） */
  loaded: boolean;
  /** 已提升（`promotedAt` 非空 = 整页只读） */
  promoted: boolean;
  /** 起点已失效（`inherited.broken`：上游副大纲已删 / 起点章或卷已 purge） */
  anchorBroken: boolean;
}): string | null {
  if (!input.loaded) return "副大纲还没加载完";
  if (input.promoted) return "已提升，内容已冻结";
  if (input.anchorBroken) return "起点已失效，无法提升";
  return null;
}