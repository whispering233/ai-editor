// 副大纲与提升路由（/api/v1/deduction/drafts/*，六个端点，2026-11）
//
// 契约：`docs/api/140-api-deduction.md`「副大纲（drafts）」全节（含 promote 的六条语义）、
// `docs/api/error-code.md`（`DEDUCTION_DRAFT_NOT_FOUND` / `DEDUCTION_ANCHOR_BROKEN` / `DEDUCTION_DRAFT_PROMOTED`）；
// 设计与不变式见 `docs/design/70-deduction.md` §5（§5.1 形状 / §5.2 出生即最终 id / §5.3 连带整链 / §5.4 纯追加）。
//
// 分工与口径（与 `routes/deduction.ts` 同风格）：
// - **库读写唯一入口 = db 包 `queries/deduction.ts`**（本层不碰表）；大纲侧只用 `storage/outline.ts` 的
//   读树 / 找节点 / 祖先路径 / **一次**原子写（`readOutlineFile` / `findOutlineNode` / `getOutlinePathIds` /
//   `writeOutlineFile`——不新增存储层函数：插入位置依赖「本条链已落地了哪些章」，是提升专有的判定）
// - **跨存储顺序不变式（不是事务）**：`outline.json` 与 SQLite 的 `promoted_at` 没有共同事务，唯一的
//   「全有全无」边界是「一次读整树 → 内存里把整条链的生成章按链首→链尾一次追加 → 一次 `writeOutlineFile`」，
//   **之后**才置 `promoted_at`（顺序固定不可反，分步注释见 `POST /drafts/:id/promote` 的 ①–⑥）；
//   两步之间中断靠**按章 id 幂等**重试补写，**不靠 409 守卫**
// - `ch-*` id **只在 `POST /drafts` 一处生成**（`generateId("ch-")`）——出生即最终 id，之后任何环节不得重新分配
// - 字段命名同 `routes/deduction.ts`：响应 camelCase，`anchor` 是输入形状原样回显（snake_case）
import { Hono } from "hono";
import {
  createDeductionDraft,
  deleteDeductionDraft,
  findOutlineNode,
  getDeductionDraft,
  getDeductionSession,
  getOutlinePathIds,
  listDeductionDrafts,
  listDeductionRounds,
  markDeductionDraftPromoted,
  nowIso,
  readOutlineFile,
  updateDeductionDraft,
  writeOutlineFile,
  type DeductionDraftRow,
  type DeductionRoundRow,
} from "@whispering233/ai-editor-db";
import type {
  DeductionAnchor,
  DeductionCandidate,
  DeductionDraft,
  DeductionDraftChapter,
  DeductionDraftSummary,
  DeductionInherited,
  DeductionPromotedEntry,
  OutlineFileChapter,
  OutlineFileTree,
  OutlineFileVolume,
  OutlineNode,
} from "@whispering233/ai-editor-shared";
import { generateId, numberVisibleOutline } from "@whispering233/ai-editor-shared";
import {
  deductionDraftCreateReqSchema,
  deductionDraftCreateResSchema,
  deductionDraftDeleteResSchema,
  deductionDraftDetailResSchema,
  deductionDraftPatchReqSchema,
  deductionDraftPatchResSchema,
  deductionDraftsResSchema,
  deductionPromoteReqSchema,
  deductionPromoteResSchema,
  type DeductionDraftPatchChapter,
} from "@whispering233/ai-editor-shared/schemas";
import { parseJsonBody } from "../json-body.js";
import { HttpError, okParsed } from "../middleware/error.js";
import { assertWorkspaceKind } from "../middleware/kind.js";
import { requireCurrentProject, type ProjectContext } from "../project-context.js";

/** 副大纲路由（与 `deductionRoutes` 同挂 `/api/v1/deduction`，index.ts；路径互不重叠） */
export const deductionDraftRoutes = new Hono();

/** 副大纲不存在（详情 / 编辑 / 删除 / 提升）→ 404 `DEDUCTION_DRAFT_NOT_FOUND` */
function draftNotFound(id: string): HttpError {
  return new HttpError(404, "DEDUCTION_DRAFT_NOT_FOUND", `副大纲不存在: ${id}`);
}

/** 推演不存在（存为副大纲时）→ 404 `DEDUCTION_SESSION_NOT_FOUND` */
function sessionNotFound(id: string): HttpError {
  return new HttpError(404, "DEDUCTION_SESSION_NOT_FOUND", `剧情推演不存在: ${id}`);
}

/** 已提升的副大纲只读 → 400 `DEDUCTION_DRAFT_PROMOTED`（改了会与 outline.json 里同 id 的副本静默分叉） */
function draftPromoted(id: string): HttpError {
  return new HttpError(400, "DEDUCTION_DRAFT_PROMOTED", `副大纲已提升为主大纲，不可再编辑: ${id}`);
}

/** 锚点解析失败（上游 draft 已删 / 起点章或卷已 purge / 无卷可落）→ 400 `DEDUCTION_ANCHOR_BROKEN`（不写半截） */
function anchorBroken(message: string): HttpError {
  return new HttpError(400, "DEDUCTION_ANCHOR_BROKEN", message);
}

/**
 * `anchor` 坏值（db 层把非法 JSON 降级成 null）→ 500：契约里它是**必选对象**，宁可显式报错也不编一份假值
 * （同 `routes/deduction.ts` 的 `requireJson`；坏行只可能来自外部改库）。
 */
function requireAnchor(value: DeductionAnchor | null, label: string, id: string): DeductionAnchor {
  if (value === null) {
    throw new HttpError(500, "INTERNAL_ERROR", `${label}损坏（非 JSON 对象）: ${id}`);
  }
  return value;
}

/** 副大纲的锚点（缺省形状里 `anchor` 恒在，坏值 → 500） */
function draftAnchor(row: DeductionDraftRow): DeductionAnchor {
  return requireAnchor(row.anchor, "副大纲起点", row.id);
}

/** draft 投影（创建 / 详情 / 编辑响应共用一个形状；`chapters` 恒为生成章，继承段不在这里） */
function toDraft(row: DeductionDraftRow): DeductionDraft {
  return {
    id: row.id,
    name: row.name,
    anchor: draftAnchor(row),
    chapters: row.chapters,
    promotedAt: row.promoted_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** 列表投影（**不回生成章正文**，只给章数；字段集见 140 文档 `GET /drafts`） */
function toDraftSummary(row: DeductionDraftRow): DeductionDraftSummary {
  return {
    id: row.id,
    name: row.name,
    chapterCount: row.chapters.length,
    anchor: draftAnchor(row),
    // 已提升标记：rail 行尾的「已提升」徽标靠它（未提升 = null，键恒在）
    promotedAt: row.promoted_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** 前置守卫（本组端点共用）：当前项目必须是小说的当前工作区（与推演端点同口径） */
function requireDeductionWorkspace(): ProjectContext {
  const project = requireCurrentProject();
  assertWorkspaceKind(project, "novel");
  return project;
}

/**
 * 「起点 → 该候选」的路径（链首 → 该候选）：由 `parent_candidate_id` 链**结构**决定——
 * 末轮贡献 `candidate_id` 本身，其余每轮贡献「被下一轮指为父」的那条候选。
 *
 * 不读 `selected_candidate_id`：正常操作下两者一致（先 `select` 才从该候选继续），但**路径的唯一确定解是结构链**；
 * 两者不一致时以结构链为准，否则「存为副大纲」会出现两种可能的冻结结果。
 *
 * 候选不属于该推演 / 父子链成环（只可能来自外部改库）→ 400 `VALIDATION_ERROR`。
 */
function candidatePath(rounds: readonly DeductionRoundRow[], candidateId: string): DeductionCandidate[] {
  const path: DeductionCandidate[] = [];
  let wanted = candidateId;
  for (;;) {
    if (path.length > rounds.length) {
      throw new HttpError(400, "VALIDATION_ERROR", `推演轮次的父子关系成环: ${candidateId}`);
    }
    const round = rounds.find((one) => one.candidates.some((candidate) => candidate.id === wanted));
    if (round === undefined) {
      throw new HttpError(400, "VALIDATION_ERROR", `候选不属于该推演: ${candidateId}`);
    }
    path.unshift(round.candidates.find((candidate) => candidate.id === wanted)!);
    if (round.parent_candidate_id === null) return path;
    wanted = round.parent_candidate_id;
  }
}

/**
 * 路径 → draft 的生成章（按路径顺序拼接，每条候选内按 `ord` 升序）：
 * **章 id 在这里出生且是最终 id**（`ch-*`，与大纲节点同一 id 空间）——提升时原样写入 `outline.json`。
 */
function draftChaptersOf(path: readonly DeductionCandidate[]): DeductionDraftChapter[] {
  return path.flatMap((candidate) =>
    [...candidate.chapters]
      .sort((a, b) => a.ord - b.ord)
      .map((chapter) => ({
        id: generateId("ch-"),
        title: chapter.title,
        summary: chapter.summary,
        ...(chapter.function === undefined ? {} : { function: chapter.function }),
        ...(chapter.tension === undefined ? {} : { tension: chapter.tension }),
        ...(chapter.tags === undefined ? {} : { tags: chapter.tags }),
      })),
  );
}

/**
 * 生成章的部分合并（`PATCH` 的语义单点）：
 * - **请求数组即新顺序**（`chapters` 是整体替换：没列出的章不存在了 ⇒ 删除；章 id 不可改）
 * - 每个条目按 id 命中既有章，未传字段保留原值
 * - 未知 id / 重复 id → 400 `VALIDATION_ERROR`
 * - 可选字段没有「清除」表达（schema 不收 `null`）：传值即覆盖、缺省即保留
 */
function mergeDraftChapters(
  existing: readonly DeductionDraftChapter[],
  patch: readonly DeductionDraftPatchChapter[],
): DeductionDraftChapter[] {
  const byId = new Map(existing.map((chapter) => [chapter.id, chapter]));
  const seen = new Set<string>();
  return patch.map((one) => {
    const base = byId.get(one.id);
    if (base === undefined) {
      throw new HttpError(400, "VALIDATION_ERROR", `生成章不属于该副大纲: ${one.id}`);
    }
    if (seen.has(one.id)) {
      throw new HttpError(400, "VALIDATION_ERROR", `生成章重复: ${one.id}`);
    }
    seen.add(one.id);
    const merged: DeductionDraftChapter = { ...base };
    if (one.title !== undefined) merged.title = one.title;
    if (one.summary !== undefined) merged.summary = one.summary;
    if (one.function !== undefined) merged.function = one.function;
    if (one.tension !== undefined) merged.tension = one.tension;
    if (one.tags !== undefined) merged.tags = one.tags;
    return merged;
  });
}

/**
 * 起点之前的只读上下文（`inherited`）：**服务端现读，draft 不存内容**，解析失败一律降级
 * `nodes: []` + `broken: true`（**不抛错**：锚点破损是历史状态，读取要如实呈现，只有提升才拒）。
 *
 * - `kind="outline"`：现读大纲树的祖先链（卷 + 起点章，**含**起点章；root 不是节点故丢弃）。
 *   可见性口径与边界起点校验同宽：章不存在 / 已软删 / 祖先链软删 / 不是章 → 破损。
 * - `kind="volume"`：该卷 + 末章（非空时；空卷只有卷）；`inherited.kind` 仍是 `outline`（卷在主大纲里）。
 * - `kind="draft"`：读上游副大纲的生成章，只到锚点章为止（含）。
 *   **不回溯上游 draft 自己的继承段**：`kind` 是单值枚举，混链无法表达（同 `chat-context.ts` 的上游链口径）。
 */
function resolveInherited(project: ProjectContext, anchor: DeductionAnchor): DeductionInherited {
  if (anchor.kind === "outline") {
    const tree = readOutlineFile(project.root);
    const nodes = outlineChainTo(tree, anchor.chapter_id);
    return nodes === null ? { kind: "outline", nodes: [], broken: true } : { kind: "outline", nodes };
  }
  if (anchor.kind === "volume") {
    const tree = readOutlineFile(project.root);
    const nodes = volumeChainTo(tree, anchor.volume_id);
    return nodes === null ? { kind: "outline", nodes: [], broken: true } : { kind: "outline", nodes };
  }
  const upstream = getDeductionDraft(project.db, anchor.draft_id);
  if (upstream === null) return { kind: "draft", nodes: [], broken: true };
  const index = upstream.chapters.findIndex((chapter) => chapter.id === anchor.chapter_id);
  if (index < 0) return { kind: "draft", nodes: [], broken: true };
  return {
    kind: "draft",
    nodes: upstream.chapters.slice(0, index + 1).map((chapter) => ({
      id: chapter.id,
      title: chapter.title,
      type: "chapter" as const,
    })),
  };
}

/** 卷起点的继承段：卷 + 末章（非空时）；卷不可见 / 非顶层可见卷 → null（= 破损） */
function volumeChainTo(
  tree: OutlineFileTree,
  volumeId: string,
): DeductionInherited["nodes"] | null {
  const volume = findOutlineNode(tree, volumeId);
  if (volume === undefined || volume.deleted === true || volume.type !== "volume") return null;
  const numbering = numberVisibleOutline(tree);
  if (!numbering.volumes.some((one) => one.volumeId === volumeId)) return null;
  const nodes: DeductionInherited["nodes"] = [{ id: volume.id, title: volume.title, type: "volume" }];
  const members = numbering.chapters.filter((chapter) => chapter.volumeId === volumeId);
  const last = members[members.length - 1];
  if (last !== undefined) {
    nodes.push({ id: last.chapterId, title: last.chapterTitle, type: "chapter" });
  }
  return nodes;
}

/** 大纲祖先链（root 之外的全部祖先 + 起点章自身）；任一环不可见 / 不是章 → null（= 破损） */
function outlineChainTo(
  tree: OutlineFileTree,
  chapterId: string,
): DeductionInherited["nodes"] | null {
  const chapter = findOutlineNode(tree, chapterId);
  if (chapter === undefined || chapter.deleted === true || chapter.type !== "chapter") return null;
  const nodes: DeductionInherited["nodes"] = [];
  for (const id of getOutlinePathIds(tree, chapterId).slice(1)) {
    const node = findOutlineNode(tree, id);
    if (node === undefined || node.deleted === true) return null;
    if (node.type === "volume" || node.type === "chapter") {
      nodes.push({ id: node.id, title: node.title, type: node.type });
    }
  }
  return nodes;
}

/** 提升的落地位置：章锚点 = 该章之后（同卷）；卷锚点 = 该卷 children 末尾 */
type PromotionLanding =
  | { kind: "chapter"; chapterId: string }
  | { kind: "volume"; volumeId: string };

/**
 * 沿 `anchor` 向上解析提升链（链首 → 目标）与**落地位置**：
 * - 锚点在主大纲 ⇒ 起点 = 该章，链里只含尚未提升的 draft；
 * - 锚点是卷（`kind="volume"`）⇒ 落地 = 该卷末尾，链首就是本 draft（卷锚点没有上游 draft）；
 * - 锚点是某份 draft（`kind="draft"`）：**未提升** ⇒ 递归排到链首方向（连带落地）；**已提升** ⇒ 它的章
 *   已在树上（同 id），起点 = 锚点章 id（该章必须在树里，否则锚点破损）。
 *
 * 环检测 = visited 集合：draft 派生链理论上无环（成环只可能来自外部改库），
 * **不设深度上限**——合法的「draft 从 draft 继续」层数由用户实际使用决定，硬上限会把正常用法误判成破损；
 * visited 集合保证循环每轮要么返回、要么新入一个 id，必然终止。
 */
function resolvePromotionChain(
  project: ProjectContext,
  target: DeductionDraftRow,
): { drafts: DeductionDraftRow[]; landing: PromotionLanding } {
  const drafts: DeductionDraftRow[] = [target];
  const visited = new Set<string>([target.id]);
  let anchor = draftAnchor(target);
  for (;;) {
    if (anchor.kind === "outline") {
      return { drafts, landing: { kind: "chapter", chapterId: anchor.chapter_id } };
    }
    if (anchor.kind === "volume") {
      return { drafts, landing: { kind: "volume", volumeId: anchor.volume_id } };
    }
    const upstream = getDeductionDraft(project.db, anchor.draft_id);
    if (upstream === null) {
      throw anchorBroken(`上游副大纲已删除，锚点解析失败: ${anchor.draft_id}`);
    }
    if (upstream.promoted_at !== null) {
      return { drafts, landing: { kind: "chapter", chapterId: anchor.chapter_id } };
    }
    if (visited.has(upstream.id)) {
      throw anchorBroken(`副大纲派生链成环: ${upstream.id}`);
    }
    visited.add(upstream.id);
    drafts.unshift(upstream);
    anchor = draftAnchor(upstream);
  }
}

/**
 * 落地卷（v1 不跨卷）：起点章必须**可见**、且挂在某个**未软删**的卷下。
 * - 章不存在 / 已软删 / 不是章 / 不属于任何卷（存量直挂 root 的章）→ 400 `DEDUCTION_ANCHOR_BROKEN`
 * - 卷已软删 → 409 `OUTLINE_ANCESTOR_DELETED`（与 `restore` 同码同语义：祖先不可见，先还原）
 */
function landingVolumeOf(tree: OutlineFileTree, chapterId: string): OutlineFileVolume {
  const chapter = findOutlineNode(tree, chapterId);
  if (chapter === undefined || chapter.type !== "chapter" || chapter.deleted === true) {
    throw anchorBroken(`副大纲起点章已不存在或不是可见章: ${chapterId}`);
  }
  const pathIds = getOutlinePathIds(tree, chapterId); // [root, 卷, 章]
  const volumeId = pathIds.length === 3 ? pathIds[1] : undefined;
  if (volumeId === undefined) {
    throw anchorBroken(`起点章不属于任何卷（存量直挂 root 的章），v1 提升不跨卷、不写 root 级章: ${chapterId}`);
  }
  const volume = findOutlineNode(tree, volumeId);
  if (volume === undefined || volume.type !== "volume") {
    throw anchorBroken(`起点章所属卷已不存在: ${volumeId}`);
  }
  if (volume.deleted === true) {
    throw new HttpError(409, "OUTLINE_ANCESTOR_DELETED", `起点章所在卷已软删: ${volumeId}`);
  }
  return volume;
}

/**
 * 卷锚点的落地卷：卷不存在 / 不是卷 → 400 `DEDUCTION_ANCHOR_BROKEN`；卷已软删 → 409 `OUTLINE_ANCESTOR_DELETED`
 * （与章锚点的「起点所在卷已软删」同码同语义：祖先不可见，先还原）。
 */
function landingVolumeById(tree: OutlineFileTree, volumeId: string): OutlineFileVolume {
  const volume = findOutlineNode(tree, volumeId);
  if (volume === undefined || volume.type !== "volume") {
    throw anchorBroken(`卷锚点的卷已不存在或不是卷: ${volumeId}`);
  }
  if (volume.deleted === true) {
    throw new HttpError(409, "OUTLINE_ANCESTOR_DELETED", `卷锚点的卷已软删: ${volumeId}`);
  }
  return volume;
}

/**
 * 生成章 → 大纲章节点（存储形态）：`title` / `summary` 直落；`function` / `tension` / `tags`
 * 进节点 `data`（**章的结构化字段住在 data 里**，schema 单源 = shared `chapterDataSchema`；
 * 不写 `status`——缺省即草稿，与大纲表单的缺省等价）。
 *
 * `children: []` 必须给：章要能挂场景（`outline-ops.createOutlineNode` 对非 scene 同口径初始化）；
 * 空摘要不落键（「空串等价于无摘要」，与节点既有口径一致）。
 */
function toOutlineChapter(chapter: DeductionDraftChapter, updatedAt: string): OutlineFileChapter {
  const data: Record<string, unknown> = {};
  if (chapter.function !== undefined) data.function = chapter.function;
  if (chapter.tension !== undefined) data.tension = chapter.tension;
  if (chapter.tags !== undefined) data.tags = chapter.tags;
  return {
    id: chapter.id, // 出生即最终 id：原样写入，不重新分配
    type: "chapter",
    title: chapter.title,
    updated_at: updatedAt,
    ...(chapter.summary === "" ? {} : { summary: chapter.summary }),
    ...(Object.keys(data).length === 0 ? {} : { data }),
    children: [],
  };
}

/** 落地后的节点投影（API 形态，形状单源 = `OutlineNode`）；树里取不到 / 不是章 ⇒ 跳过 */
function landedNodes(tree: OutlineFileTree, chapterIds: readonly string[]): OutlineNode[] {
  return chapterIds.flatMap((id) => {
    const node = findOutlineNode(tree, id);
    if (node === undefined || node.type !== "chapter") return [];
    return [
      {
        id: node.id,
        type: "chapter" as const,
        title: node.title,
        ...(node.summary === undefined ? {} : { summary: node.summary }),
        ...(node.data === undefined ? {} : { data: node.data }),
        updatedAt: node.updated_at,
        ...(node.deleted === true ? { deleted: true } : {}),
        ...(node.deleted_at === undefined ? {} : { deletedAt: node.deleted_at }),
      },
    ];
  });
}

/** 章所属卷 id（幂等命中时现算 `volumeId`）；章不在树里 / 无卷 ⇒ 空串（已无落地位置可言） */
function volumeIdOfChapter(tree: OutlineFileTree, chapterId: string | undefined): string {
  if (chapterId === undefined) return "";
  if (findOutlineNode(tree, chapterId) === undefined) return "";
  const pathIds = getOutlinePathIds(tree, chapterId);
  return pathIds.length === 3 ? (pathIds[1] ?? "") : "";
}

// POST /api/v1/deduction/drafts —— 存为副大纲（把「起点 → 该候选」的整条路径冻结成 draft）
deductionDraftRoutes.post("/drafts", async (c) => {
  const project = requireDeductionWorkspace();
  const data = await parseJsonBody(c, deductionDraftCreateReqSchema);
  const session = getDeductionSession(project.db, data.session_id);
  if (session === null) throw sessionNotFound(data.session_id);
  const rounds = listDeductionRounds(project.db, data.session_id);
  const chapters = draftChaptersOf(candidatePath(rounds, data.candidate_id));
  const row = createDeductionDraft(project.db, {
    name: data.name,
    // 锚点 = 该推演的 anchor **原样拷贝**（不推测「上游 draft」是谁：上游就是推演的起点）
    anchor: requireAnchor(session.anchor, "边界起点", session.id),
    chapters,
  });
  return okParsed(c, deductionDraftCreateResSchema, { draft: toDraft(row) }, "draft");
});

// GET /api/v1/deduction/drafts —— 全部副大纲（按 updatedAt 倒序，db 层已排）
//
// 坏行（`anchor` 不是 JSON 对象）**跳过 + 记日志**，不让一行坏数据打挂整个列表
// （与 `GET /deduction/sessions` 同处置）；详情 / 编辑 / 提升仍显式 500——直接要它就不能编假值。
deductionDraftRoutes.get("/drafts", (c) => {
  const project = requireDeductionWorkspace();
  const drafts = listDeductionDrafts(project.db).flatMap((row) => {
    try {
      return [toDraftSummary(row)];
    } catch (err) {
      console.error("[deduction] 副大纲行损坏，已从列表跳过:", row.id, err);
      return [];
    }
  });
  return okParsed(c, deductionDraftsResSchema, { drafts }, "drafts");
});

// GET /api/v1/deduction/drafts/:id —— 详情 + `inherited`（起点之前的只读上下文；破损不抛错）
deductionDraftRoutes.get("/drafts/:id", (c) => {
  const project = requireDeductionWorkspace();
  const id = c.req.param("id");
  const row = getDeductionDraft(project.db, id);
  if (row === null) throw draftNotFound(id);
  const draft = toDraft(row);
  return okParsed(
    c,
    deductionDraftDetailResSchema,
    { draft, inherited: resolveInherited(project, draft.anchor) },
    "draft detail",
  );
});

// PATCH /api/v1/deduction/drafts/:id —— 改名 / 编辑生成章（已提升 → 400；空对象 = 幂等不写库）
deductionDraftRoutes.patch("/drafts/:id", async (c) => {
  const project = requireDeductionWorkspace();
  const id = c.req.param("id");
  // 字段全可选 ⇒ 空 body 视为「不改」
  const data = await parseJsonBody(c, deductionDraftPatchReqSchema, { emptyAs: "object" });
  const existing = getDeductionDraft(project.db, id);
  if (existing === null) throw draftNotFound(id);
  if (existing.promoted_at !== null) throw draftPromoted(id);
  // 空对象 = 幂等（同 `PATCH /sessions/:id`）：不写库、不推进 updatedAt
  if (data.name === undefined && data.chapters === undefined) {
    return okParsed(c, deductionDraftPatchResSchema, { draft: toDraft(existing) }, "draft");
  }
  const patch: { name?: string; chapters?: DeductionDraftChapter[] } = {};
  if (data.name !== undefined) patch.name = data.name;
  if (data.chapters !== undefined) patch.chapters = mergeDraftChapters(existing.chapters, data.chapters);
  const stamped = updateDeductionDraft(project.db, id, patch);
  if (stamped === null) {
    // 事务内复核：读之后被删 / 被并发提升（db 层把「不存在」与「已提升」都收成 null）——两者分开报
    const again = getDeductionDraft(project.db, id);
    if (again === null) throw draftNotFound(id);
    throw draftPromoted(id);
  }
  const updated = getDeductionDraft(project.db, id);
  if (updated === null) throw draftNotFound(id); // 刚写完又被删：不留假成功
  return okParsed(c, deductionDraftPatchResSchema, { draft: toDraft(updated) }, "draft");
});

// DELETE /api/v1/deduction/drafts/:id —— 物理删（下游 draft 不级联删，它们的锚点转破损）
deductionDraftRoutes.delete("/drafts/:id", (c) => {
  const project = requireDeductionWorkspace();
  const id = c.req.param("id");
  if (!deleteDeductionDraft(project.db, id)) throw draftNotFound(id);
  return okParsed(c, deductionDraftDeleteResSchema, { deleted: true }, "draft delete");
});

// POST /api/v1/deduction/drafts/:id/promote —— 提升为大纲（连带落地整条链；纯追加；按章 id 幂等）
//
// 六条语义（`docs/api/140-api-deduction.md`「POST /drafts/:id/promote」逐条落地）：
// ① 已提升 ⇒ `alreadyPromoted: true` + 上次的落地清单（现算），**本次不写任何东西**（不是 409）
// ② 沿 anchor 向上解析，未提升的上游 draft 先递归提升（链首 → 链尾）
// ③ 跨存储**没有事务**：一次读整树 → 内存里把整条链的章按链首→链尾一次追加 → **一次**原子写
// ④ **先写树、后置 `promoted_at`**（顺序固定不可反）；中断窗口的重试靠**按章 id 幂等**（树里已有就跳过）
// ⑤ 落地位置：章锚点 = 起点章之后（同卷）；卷锚点 = 该卷 children 末尾。v1 不跨卷；children 顺序即章序
// ⑥ 不软删任何既有节点（`mode = "append"`）
deductionDraftRoutes.post("/drafts/:id/promote", async (c) => {
  const project = requireDeductionWorkspace();
  const id = c.req.param("id");
  // 空 body 合法（契约 `{}`）：不带 body 也成功
  await parseJsonBody(c, deductionPromoteReqSchema, { emptyAs: "object" });
  const target = getDeductionDraft(project.db, id);
  if (target === null) throw draftNotFound(id);
  const tree = readOutlineFile(project.root);
  const now = nowIso();

  // ① 幂等命中：`promoted_at` 已非空 ⇒ 直接返回上次的落地清单，本次不写任何东西。
  //    清单现算 = 「本 draft 的章 id 在树里存在的那些」（不需要新存储）。
  if (target.promoted_at !== null) {
    const landed = target.chapters
      .filter((chapter) => findOutlineNode(tree, chapter.id) !== undefined)
      .map((chapter) => chapter.id);
    const promoted: DeductionPromotedEntry[] = [
      { draftId: target.id, name: target.name, createdNodeIds: landed, volumeId: volumeIdOfChapter(tree, landed[0]) },
    ];
    return okParsed(
      c,
      deductionPromoteResSchema,
      { alreadyPromoted: true, promoted, nodes: landedNodes(tree, landed) },
      "promote",
    );
  }

  // ② 链解析（只读 db；锚点破损在这里就中止，不写半截）
  const chain = resolvePromotionChain(project, target);
  // ③ 落地位置校验（树已在上方**一次读入**；400 破损 / 409 祖先软删都在任何写入之前抛出）
  const landing = chain.landing;
  const volume =
    landing.kind === "volume" ? landingVolumeById(tree, landing.volumeId) : landingVolumeOf(tree, landing.chapterId);
  // 章锚点的「插在谁之后」；卷锚点 = null（追加到卷末）。先落成常量，避免在回调里依赖判别属性的窄化
  const insertAfterChapterId = landing.kind === "chapter" ? landing.chapterId : null;

  // ④ 内存改：整条链的生成章按「链首 → 链尾」一次追加，已存在的章 id 跳过（幂等重试的唯一判据）
  const children = volume.children ?? (volume.children = []);
  const chainChapters = chain.drafts.flatMap((draft) => draft.chapters);
  const chainChapterIds = new Set(chainChapters.map((chapter) => chapter.id));
  const created: OutlineFileChapter[] = [];
  for (const chapter of chainChapters) {
    if (findOutlineNode(tree, chapter.id) !== undefined) continue; // 上次中断已写进树 ⇒ 跳过
    created.push(toOutlineChapter(chapter, now));
  }
  if (created.length > 0) {
    // 插入点：章锚点 = 起点章之后；卷锚点 = 卷末（children 末尾，软删章仍占位）。
    // 若链上已有章先落在这卷里（中断后重试），接在它们后面，链序不断档。
    // children 数组顺序即章序（与 `move` / 新建节点同口径：**没有独立 order 字段**）。
    let insertAt =
      insertAfterChapterId === null
        ? children.length
        : children.findIndex((child) => child.id === insertAfterChapterId) + 1;
    for (const [index, child] of children.entries()) {
      if (chainChapterIds.has(child.id)) insertAt = Math.max(insertAt, index + 1);
    }
    children.splice(insertAt, 0, ...created);
    volume.updated_at = now; // 父卷版本戳（children 变更，同 create/move 口径）
    // ⑤ **唯一的原子写**——跨存储「全有全无」边界就在这里
    writeOutlineFile(project.root, tree);
  }

  // ⑥ 先写树、后置 `promoted_at`（链首 → 链尾）：与上一步不可交换，中断窗口由 ④ 的按 id 幂等兜住
  for (const draft of chain.drafts) markDeductionDraftPromoted(project.db, draft.id, now);

  const promoted: DeductionPromotedEntry[] = chain.drafts.map((draft) => ({
    draftId: draft.id,
    name: draft.name,
    // 该 draft 的章中「已在树里落地」的 id（本次新写的 + 之前中断已写的）——与幂等命中口径同一把尺子
    createdNodeIds: draft.chapters
      .filter((chapter) => findOutlineNode(tree, chapter.id) !== undefined)
      .map((chapter) => chapter.id),
    volumeId: volume.id,
  }));
  return okParsed(
    c,
    deductionPromoteResSchema,
    { alreadyPromoted: false, promoted, nodes: landedNodes(tree, chainChapters.map((chapter) => chapter.id)) },
    "promote",
  );
});