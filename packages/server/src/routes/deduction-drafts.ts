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
import { generateId, isVisibleNode, numberVisibleOutline } from "@whispering233/ai-editor-shared";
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
import { requireJsonColumn } from "../json-column.js";
import { HttpError, okParsed } from "../middleware/error.js";
import { assertWorkspaceKind } from "../middleware/kind.js";
import { requireCurrentProject, type ProjectContext } from "../project-context.js";

export const deductionDraftRoutes = new Hono();

function draftNotFound(id: string): HttpError {
  return new HttpError(404, "DEDUCTION_DRAFT_NOT_FOUND", `副大纲不存在: ${id}`);
}

function sessionNotFound(id: string): HttpError {
  return new HttpError(404, "DEDUCTION_SESSION_NOT_FOUND", `剧情推演不存在: ${id}`);
}

function draftPromoted(id: string): HttpError {
  return new HttpError(400, "DEDUCTION_DRAFT_PROMOTED", `副大纲已提升为主大纲，不可再编辑: ${id}`);
}

function anchorBroken(message: string): HttpError {
  return new HttpError(400, "DEDUCTION_ANCHOR_BROKEN", message);
}

function draftAnchor(row: DeductionDraftRow): DeductionAnchor {
  return requireJsonColumn(row.anchor, "副大纲起点", row.id);
}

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

function toDraftSummary(row: DeductionDraftRow): DeductionDraftSummary {
  return {
    id: row.id,
    name: row.name,
    chapterCount: row.chapters.length,
    anchor: draftAnchor(row),
    promotedAt: row.promoted_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function requireDeductionWorkspace(): ProjectContext {
  const project = requireCurrentProject();
  assertWorkspaceKind(project, "novel");
  return project;
}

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

function outlineChainTo(
  tree: OutlineFileTree,
  chapterId: string,
): DeductionInherited["nodes"] | null {
  const chapter = findOutlineNode(tree, chapterId);
  if (chapter === undefined || chapter.deleted === true || chapter.type !== "chapter") return null;
  const nodes: DeductionInherited["nodes"] = [];
  for (const id of getOutlinePathIds(tree, chapterId).slice(1)) {
    const node = findOutlineNode(tree, id);
    if (!isVisibleNode(node)) return null;
    if (node.type === "volume" || node.type === "chapter") {
      nodes.push({ id: node.id, title: node.title, type: node.type });
    }
  }
  return nodes;
}

type PromotionLanding =
  | { kind: "chapter"; chapterId: string }
  | { kind: "volume"; volumeId: string };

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

function landingVolumeOf(tree: OutlineFileTree, chapterId: string): OutlineFileVolume {
  const chapter = findOutlineNode(tree, chapterId);
  if (chapter === undefined || chapter.type !== "chapter" || chapter.deleted === true) {
    throw anchorBroken(`副大纲起点章已不存在或不是可见章: ${chapterId}`);
  }
  const pathIds = getOutlinePathIds(tree, chapterId);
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

function toOutlineChapter(chapter: DeductionDraftChapter, updatedAt: string): OutlineFileChapter {
  const data: Record<string, unknown> = {};
  if (chapter.function !== undefined) data.function = chapter.function;
  if (chapter.tension !== undefined) data.tension = chapter.tension;
  if (chapter.tags !== undefined) data.tags = chapter.tags;
  return {
    id: chapter.id,
    type: "chapter",
    title: chapter.title,
    updated_at: updatedAt,
    ...(chapter.summary === "" ? {} : { summary: chapter.summary }),
    ...(Object.keys(data).length === 0 ? {} : { data }),
    children: [],
  };
}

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

function volumeIdOfChapter(tree: OutlineFileTree, chapterId: string | undefined): string {
  if (chapterId === undefined) return "";
  if (findOutlineNode(tree, chapterId) === undefined) return "";
  const pathIds = getOutlinePathIds(tree, chapterId);
  return pathIds.length === 3 ? (pathIds[1] ?? "") : "";
}

deductionDraftRoutes.post("/drafts", async (c) => {
  const project = requireDeductionWorkspace();
  const data = await parseJsonBody(c, deductionDraftCreateReqSchema);
  const session = getDeductionSession(project.db, data.session_id);
  if (session === null) throw sessionNotFound(data.session_id);
  const rounds = listDeductionRounds(project.db, data.session_id);
  const chapters = draftChaptersOf(candidatePath(rounds, data.candidate_id));
  const row = createDeductionDraft(project.db, {
    name: data.name,
    anchor: requireJsonColumn(session.anchor, "边界起点", session.id),
    chapters,
  });
  return okParsed(c, deductionDraftCreateResSchema, { draft: toDraft(row) }, "draft");
});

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

deductionDraftRoutes.patch("/drafts/:id", async (c) => {
  const project = requireDeductionWorkspace();
  const id = c.req.param("id");
  const data = await parseJsonBody(c, deductionDraftPatchReqSchema, { emptyAs: "object" });
  const existing = getDeductionDraft(project.db, id);
  if (existing === null) throw draftNotFound(id);
  if (existing.promoted_at !== null) throw draftPromoted(id);
  if (data.name === undefined && data.chapters === undefined) {
    return okParsed(c, deductionDraftPatchResSchema, { draft: toDraft(existing) }, "draft");
  }
  const patch: { name?: string; chapters?: DeductionDraftChapter[] } = {};
  if (data.name !== undefined) patch.name = data.name;
  if (data.chapters !== undefined) patch.chapters = mergeDraftChapters(existing.chapters, data.chapters);
  const stamped = updateDeductionDraft(project.db, id, patch);
  if (stamped === null) {
    const again = getDeductionDraft(project.db, id);
    if (again === null) throw draftNotFound(id);
    throw draftPromoted(id);
  }
  const updated = getDeductionDraft(project.db, id);
  if (updated === null) throw draftNotFound(id);
  return okParsed(c, deductionDraftPatchResSchema, { draft: toDraft(updated) }, "draft");
});

deductionDraftRoutes.delete("/drafts/:id", (c) => {
  const project = requireDeductionWorkspace();
  const id = c.req.param("id");
  if (!deleteDeductionDraft(project.db, id)) throw draftNotFound(id);
  return okParsed(c, deductionDraftDeleteResSchema, { deleted: true }, "draft delete");
});

deductionDraftRoutes.post("/drafts/:id/promote", async (c) => {
  const project = requireDeductionWorkspace();
  const id = c.req.param("id");
  await parseJsonBody(c, deductionPromoteReqSchema, { emptyAs: "object" });
  const target = getDeductionDraft(project.db, id);
  if (target === null) throw draftNotFound(id);
  const tree = readOutlineFile(project.root);
  const now = nowIso();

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

  const chain = resolvePromotionChain(project, target);
  const landing = chain.landing;
  const volume =
    landing.kind === "volume" ? landingVolumeById(tree, landing.volumeId) : landingVolumeOf(tree, landing.chapterId);
  const insertAfterChapterId = landing.kind === "chapter" ? landing.chapterId : null;

  const children = volume.children ?? (volume.children = []);
  const chainChapters = chain.drafts.flatMap((draft) => draft.chapters);
  const chainChapterIds = new Set(chainChapters.map((chapter) => chapter.id));
  const created: OutlineFileChapter[] = [];
  for (const chapter of chainChapters) {
    if (findOutlineNode(tree, chapter.id) !== undefined) continue;
    created.push(toOutlineChapter(chapter, now));
  }
  if (created.length > 0) {
    let insertAt =
      insertAfterChapterId === null
        ? children.length
        : children.findIndex((child) => child.id === insertAfterChapterId) + 1;
    for (const [index, child] of children.entries()) {
      if (chainChapterIds.has(child.id)) insertAt = Math.max(insertAt, index + 1);
    }
    children.splice(insertAt, 0, ...created);
    volume.updated_at = now;
    writeOutlineFile(project.root, tree);
  }

  for (const draft of chain.drafts) markDeductionDraftPromoted(project.db, draft.id, now);

  const promoted: DeductionPromotedEntry[] = chain.drafts.map((draft) => ({
    draftId: draft.id,
    name: draft.name,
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