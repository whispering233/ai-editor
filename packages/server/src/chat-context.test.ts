import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  createDeductionDraft,
  createDeductionSession,
  createEntity,
  findOutlineNode,
  insertDeductionRound,
  readOutlineFile,
  SCHEMA_VERSION,
  upsertDocument,
  writeOutlineFile,
} from "@whispering233/ai-editor-db";
import {
  ANNOTATION_MAX_PER_SUBMISSION,
  DEDUCTION_CANDIDATES_PER_ROUND,
  DEDUCTION_NEARBY_CHAPTERS_MAX,
  type DeductionContext,
  type DeductionParams,
  type OutlineFileTree,
} from "@whispering233/ai-editor-shared";
import { buildFocusText, deductionRoundText, resolveAnnotationReviewTarget } from "./chat-context.js";
import { HttpError } from "./middleware/error.js";
import { closeProject, initProject, type ProjectContext } from "./project-context.js";

const T0 = "2026-11-01T10:00:00Z";

const CHAPTER_TEXT_MARK = "正文独有标记4f7a";

const tmpDirs: string[] = [];
const openProjects: ProjectContext[] = [];

function outline(): OutlineFileTree {
  const chapter = (id: string, title: string, summary?: string) => ({
    id,
    type: "chapter" as const,
    title,
    updated_at: T0,
    ...(summary === undefined ? {} : { summary }),
    children: [],
  });
  return {
    id: "root",
    type: "root",
    schema_version: SCHEMA_VERSION,
    children: [
      {
        id: "vol-1",
        type: "volume",
        title: "第一卷",
        updated_at: T0,
        children: [chapter("ch-1", "血夜", "家破人亡"), chapter("ch-2", "晨曦", "入宗"), chapter("ch-3", "归途")],
      },
      {
        id: "vol-2",
        type: "volume",
        title: "第二卷",
        updated_at: T0,
        children: [chapter("ch-4", "远行"), chapter("ch-5", "尾声")],
      },
    ],
  };
}

function openProjectWithOutline(tree: OutlineFileTree = outline()): ProjectContext {
  const root = mkdtempSync(join(tmpdir(), "ai-editor-chat-context-"));
  tmpDirs.push(root);
  const project = initProject(root);
  openProjects.push(project);
  writeOutlineFile(project.root, tree);
  return project;
}

function params(overrides: Partial<DeductionParams> = {}): DeductionParams {
  return { chapter_count: 3, labels: ["错失良机", null, null], ...overrides };
}

function deductionContext(sessionId: string, overrides: Partial<DeductionContext> = {}): DeductionContext {
  return { session_id: sessionId, params: params(), ...overrides };
}

afterEach(() => {
  for (const project of openProjects.splice(0)) closeProject(project);
  for (const dir of tmpDirs.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

describe("剧情推演本轮段：起点与邻近骨架", () => {
  it("outline 起点：章号 · 标题 · 计划摘要 + 起点所在卷的邻近骨架进注入；正文与全书章清单一字不进", () => {
    const project = openProjectWithOutline();
    upsertDocument(project.db, {
      ownerKind: "chapter",
      ownerId: "ch-2",
      content: "[]",
      contentText: CHAPTER_TEXT_MARK,
      now: T0,
    });
    const session = createDeductionSession(project.db, {
      name: "从晨曦往下推",
      anchor: { kind: "outline", chapter_id: "ch-2" },
    });

    const text = deductionRoundText(project, deductionContext(session.id));

    expect(text).toContain("起点：第2章 · 晨曦");
    expect(text).toContain("计划摘要：入宗");
    expect(text).toContain("邻近骨架（起点所在卷的章：章号 · 标题 · 摘要）：");
    expect(text).toContain("第1章 · 血夜 · 家破人亡");
    expect(text).toContain("第2章 · 晨曦 · 入宗");
    expect(text).toContain("第3章 · 归途");
    expect(text).not.toContain(CHAPTER_TEXT_MARK);
    expect(text).not.toContain("远行");
    expect(text).not.toContain("尾声");
    expect(text).not.toContain("submit_deduction_round");
  });

  it("volume 起点（非空卷）：卷号 · 卷名 · 卷末（最后一章）+ 该卷邻近骨架；没有上游链", () => {
    const project = openProjectWithOutline();
    const session = createDeductionSession(project.db, {
      name: "从第一卷卷末往下推",
      anchor: { kind: "volume", volume_id: "vol-1" },
    });

    const text = deductionRoundText(project, deductionContext(session.id));

    expect(text).toContain("起点：第1卷 · 第一卷 · 卷末（最后一章：第3章 归途）");
    expect(text).toContain("邻近骨架（起点所在卷的章：章号 · 标题 · 摘要）：");
    expect(text).toContain("第1章 · 血夜 · 家破人亡");
    expect(text).toContain("第2章 · 晨曦 · 入宗");
    expect(text).toContain("第3章 · 归途");
    expect(text).not.toContain("远行");
    expect(text).not.toContain("尾声");
    expect(text).not.toContain("上游链");
    expect(text).not.toContain("计划摘要：");
  });

  it("volume 起点（空卷）：卷首（本卷暂无章），邻近骨架段留空", () => {
    const tree = outline();
    tree.children.push({ id: "vol-empty", type: "volume", title: "空卷", updated_at: T0, children: [] });
    const project = openProjectWithOutline(tree);
    const session = createDeductionSession(project.db, {
      name: "从空卷开篇",
      anchor: { kind: "volume", volume_id: "vol-empty" },
    });

    const text = deductionRoundText(project, deductionContext(session.id));

    expect(text).toContain("起点：第3卷 · 空卷 · 卷首（本卷暂无章）");
    expect(text).not.toContain("邻近骨架");
    expect(text).not.toContain("上游链");
  });

  it("邻近骨架有条数上限（DEDUCTION_NEARBY_CHAPTERS_MAX）：超出时只列前 N 章 + 一行总章数", () => {
    const total = DEDUCTION_NEARBY_CHAPTERS_MAX + 2;
    const tree: OutlineFileTree = {
      id: "root",
      type: "root",
      schema_version: SCHEMA_VERSION,
      children: [
        {
          id: "vol-1",
          type: "volume",
          title: "长卷",
          updated_at: T0,
          children: Array.from({ length: total }, (_, i) => ({
            id: `ch-${i + 1}`,
            type: "chapter" as const,
            title: `第${i + 1}篇`,
            updated_at: T0,
            children: [],
          })),
        },
      ],
    };
    const project = openProjectWithOutline(tree);
    const session = createDeductionSession(project.db, {
      name: "长卷推演",
      anchor: { kind: "outline", chapter_id: "ch-1" },
    });

    const text = deductionRoundText(project, deductionContext(session.id));

    expect(text).toContain(`第${DEDUCTION_NEARBY_CHAPTERS_MAX}篇`);
    expect(text).not.toContain(`第${DEDUCTION_NEARBY_CHAPTERS_MAX + 1}篇`);
    expect(text).toContain(`（本卷共 ${total} 章，此处只列前 ${DEDUCTION_NEARBY_CHAPTERS_MAX} 章）`);
  });

  it("draft 起点：读副大纲的生成章，并给「上游链」（到起点章为止的生成章）", () => {
    const project = openProjectWithOutline();
    const draft = createDeductionDraft(project.db, {
      name: "废太子线",
      anchor: { kind: "outline", chapter_id: "ch-1" },
      chapters: [
        { id: "ch-d1", title: "夺嫡", summary: "太子被废" },
        { id: "ch-d2", title: "夜遁", summary: "连夜出城" },
        { id: "ch-d3", title: "回头", summary: "折返" },
      ],
    });
    const session = createDeductionSession(project.db, {
      name: "从夜遁继续",
      anchor: { kind: "draft", draft_id: draft.id, chapter_id: "ch-d2" },
    });

    const text = deductionRoundText(project, deductionContext(session.id));

    expect(text).toContain("起点：副大纲《废太子线》第2章 · 夜遁");
    expect(text).toContain("计划摘要：连夜出城");
    expect(text).toContain("上游链（起点所在副大纲的生成章，到起点章为止：章序 · 标题 · 摘要）：");
    expect(text).toContain("第1章 · 夺嫡 · 太子被废");
    expect(text).toContain("第2章 · 夜遁 · 连夜出城");
    expect(text).not.toContain("第3章 · 回头");
    expect(text).not.toContain("邻近骨架");
  });
});

describe("剧情推演本轮段：故事前提（根轮 + 卷锚点 + 空卷）", () => {
  function treeWithEmptyVolume(): OutlineFileTree {
    const result = outline();
    result.children.push({ id: "vol-empty", type: "volume", title: "空卷", updated_at: T0, children: [] });
    return result;
  }

  it("空卷 + 根轮：前提进注入；未填则不注入（服务端不硬校验）", () => {
    const project = openProjectWithOutline(treeWithEmptyVolume());
    const session = createDeductionSession(project.db, {
      name: "空卷开篇",
      anchor: { kind: "volume", volume_id: "vol-empty" },
    });

    const withPremise = deductionRoundText(
      project,
      deductionContext(session.id, { params: params({ premise: "少年在末世醒来，只剩一枚铜钱" }) }),
    );
    expect(withPremise).toContain("故事前提：少年在末世醒来，只剩一枚铜钱");

    const withoutPremise = deductionRoundText(project, deductionContext(session.id));
    expect(withoutPremise).not.toContain("故事前提：");
  });

  it("章锚点 / 非空卷 / 有父候选：前提都不注入（只按起点事实）", () => {
    const project = openProjectWithOutline(treeWithEmptyVolume());
    const chapterSession = createDeductionSession(project.db, {
      name: "从章继续",
      anchor: { kind: "outline", chapter_id: "ch-1" },
    });
    const nonEmptyVolumeSession = createDeductionSession(project.db, {
      name: "从非空卷末",
      anchor: { kind: "volume", volume_id: "vol-1" },
    });
    const emptyVolumeSession = createDeductionSession(project.db, {
      name: "从空卷子轮",
      anchor: { kind: "volume", volume_id: "vol-empty" },
    });
    const premise = "这段前提不该进这些场景";
    for (const text of [
      deductionRoundText(project, deductionContext(chapterSession.id, { params: params({ premise }) })),
      deductionRoundText(project, deductionContext(nonEmptyVolumeSession.id, { params: params({ premise }) })),
      deductionRoundText(
        project,
        deductionContext(emptyVolumeSession.id, {
          parent_candidate_id: "dc-parent",
          params: params({ premise }),
        }),
      ),
    ]) {
      expect(text).not.toContain("故事前提：");
    }
  });
});

describe("剧情推演本轮段：参数（不含推演边界）", () => {
  it("不注入推演边界（边界是讨论阶段的事实）", () => {
    const project = openProjectWithOutline();
    project.config = { ...project.config, deduction_nodes: ["ch-1", "ch-3"] };
    const session = createDeductionSession(project.db, {
      name: "两标记推演",
      anchor: { kind: "outline", chapter_id: "ch-1" },
    });

    const text = deductionRoundText(project, deductionContext(session.id));

    expect(text).not.toContain("推演边界");
    expect(text).not.toContain("边界起点 ·");
    expect(text).not.toContain("边界终点 ·");
  });

  it("本轮参数：章数 / 目标 / 必含 / 禁忌 / 强度 / 功能进注入；三格标签「必须遵守」与「由你自定」分明", () => {
    const project = openProjectWithOutline();
    const entity = createEntity(project.db, { type: "character", name: "沈砚" });
    const session = createDeductionSession(project.db, {
      name: "参数推演",
      anchor: { kind: "outline", chapter_id: "ch-1" },
    });
    const context = deductionContext(session.id, {
      params: params({
        goal: "让他付出代价",
        must_include: [{ type: "character", id: entity.id }],
        forbidden: "不要用失忆梗",
        tension: "high",
        function: "turn",
        labels: ["错失良机", null, "孤注一掷"],
      }),
    });

    const text = deductionRoundText(project, context);

    expect(text).toContain(`- 候选条数：${DEDUCTION_CANDIDATES_PER_ROUND} 条（必须遵守）`);
    expect(text).toContain("- 章数：每条候选最多 3 章（必须遵守）");
    expect(text).toContain("- 目标：让他付出代价（必须遵守）");
    expect(text).toContain(`- 必含要素：character「沈砚」(id=${entity.id})`);
    expect(text).toContain("- 禁忌：不要用失忆梗（必须遵守）");
    expect(text).toContain("- 冲突强度：高（必须遵守）");
    expect(text).toContain("- 结构功能：转折（必须遵守）");
    expect(text).toContain("  · 第1格：“错失良机”（必须遵守）");
    expect(text).toContain("  · 第2格：由你自定");
    expect(text).toContain("  · 第3格：“孤注一掷”（必须遵守）");
  });

  it("本轮参数：全部留空 → 每一项都明说「由你自定」/「不约束」，不留空行", () => {
    const project = openProjectWithOutline();
    const session = createDeductionSession(project.db, {
      name: "无参数推演",
      anchor: { kind: "outline", chapter_id: "ch-1" },
    });

    const text = deductionRoundText(
      project,
      deductionContext(session.id, { params: params({ labels: [null, null, null] }) }),
    );

    expect(text).toContain("- 目标：未指定（由你自定）");
    expect(text).toContain("- 必含要素：未指定（不约束）");
    expect(text).toContain("- 禁忌：未指定（不约束）");
    expect(text).toContain("- 冲突强度：未指定（由你自定）");
    expect(text).toContain("- 结构功能：未指定（由你自定）");
    for (const slot of ["第1格", "第2格", "第3格"]) expect(text).toContain(`  · ${slot}：由你自定`);
  });
});

describe("剧情推演本轮段：起点失效不抛错", () => {
  it("起点章已软删（purge / 删章）→ 注入「起点已失效」说明，不抛错", () => {
    const project = openProjectWithOutline();
    const session = createDeductionSession(project.db, {
      name: "起点被删的推演",
      anchor: { kind: "outline", chapter_id: "ch-2" },
    });
    const tree = readOutlineFile(project.root);
    const node = findOutlineNode(tree, "ch-2");
    expect(node).toBeDefined();
    node!.deleted = true;
    writeOutlineFile(project.root, tree);

    const text = deductionRoundText(project, deductionContext(session.id));

    expect(text).toContain("起点已失效");
    expect(text).toContain("不要编造");
    expect(text).not.toContain("起点：第2章");
  });

  it("卷起点已失效（卷不存在）→ 同样只给说明，不抛错", () => {
    const project = openProjectWithOutline();
    const session = createDeductionSession(project.db, {
      name: "卷没了的推演",
      anchor: { kind: "volume", volume_id: "vol-404" },
    });
    expect(() => deductionRoundText(project, deductionContext(session.id))).not.toThrow();
    expect(deductionRoundText(project, deductionContext(session.id))).toContain("起点已失效");
  });

  it("副大纲已删（anchor 解析不到）→ 同样只给说明，不抛错", () => {
    const project = openProjectWithOutline();
    const session = createDeductionSession(project.db, {
      name: "上游 draft 被删的推演",
      anchor: { kind: "draft", draft_id: "df-gone", chapter_id: "ch-d1" },
    });

    expect(() => deductionRoundText(project, deductionContext(session.id))).not.toThrow();
    expect(deductionRoundText(project, deductionContext(session.id))).toContain("起点已失效");
  });

  it("推演本身不存在（并发删）→ 同样只给说明，不抛错", () => {
    const project = openProjectWithOutline();
    const text = deductionRoundText(project, deductionContext("dd-gone"));
    expect(text).toContain("起点已失效");
  });
});

describe("剧情推演本轮段：与已存在的轮次无关", () => {
  it("推演已有轮次 → 注入段仍只给起点 / 边界 / 参数（不复述历史候选）", () => {
    const project = openProjectWithOutline();
    const session = createDeductionSession(project.db, {
      name: "已有轮次的推演",
      anchor: { kind: "outline", chapter_id: "ch-1" },
    });
    insertDeductionRound(project.db, {
      sessionId: session.id,
      params: params(),
      candidates: [
        { label: "旧走向一", chapters: [{ title: "旧章一", summary: "旧摘要一" }] },
        { label: "旧走向二", chapters: [{ title: "旧章二", summary: "旧摘要二" }] },
        { label: "旧走向三", chapters: [{ title: "旧章三", summary: "旧摘要三" }] },
      ],
    });

    const text = deductionRoundText(project, deductionContext(session.id));

    expect(text).toContain("起点：第1章 · 血夜");
    expect(text).not.toContain("旧走向一");
    expect(text).not.toContain("旧章一");
  });
});
describe("推演筹备注入（deduction_prep）", () => {
  it("固定说明段：故事前提 / 主角欲望 / 前三章走向；不写正文；不读推演边界", () => {
    const project = openProjectWithOutline();
    project.config = { ...project.config, deduction_nodes: ["ch-1", "ch-3"] };
    const text = buildFocusText(project, { deduction_prep: true })!;
    expect(text).toContain("剧情推演筹备");
    expect(text).toContain("故事前提");
    expect(text).toContain("主角的欲望");
    expect(text).toContain("前三章");
    expect(text).toContain("不写正文");
    expect(text).not.toContain("推演边界集合");
    expect(buildFocusText(project, {})).toBeUndefined();
  });
});

describe("段落批注审稿注入（annotation_review）", () => {
  it("只给事实：章号 + 章名 + 章 id + 类型目录 + 「只锚定你确实读到的原句」+ 单轮上限；正文不进", () => {
    const project = openProjectWithOutline();
    upsertDocument(project.db, {
      ownerKind: "chapter",
      ownerId: "ch-2",
      content: JSON.stringify({ blocks: [] }),
      contentText: `${CHAPTER_TEXT_MARK}他推开门。`,
      now: T0,
    });

    const text = buildFocusText(project, { annotation_review: { chapter_id: "ch-2" } })!;
    expect(text).toContain("段落批注：");
    expect(text).toContain("第1卷第2章");
    expect(text).toContain("「晨曦」");
    expect(text).toContain("id=ch-2");
    expect(text).toContain("只锚定你确实读到的原句");
    expect(text).toContain(`单次最多 ${ANNOTATION_MAX_PER_SUBMISSION} 条`);
    expect(text).toContain("submit_annotations");
    expect(text).toContain("structure=结构与节奏");
    expect(text).toContain("prose=句子与文笔");
    expect(text).toContain("general 只给旧数据");
    expect(text).not.toContain(CHAPTER_TEXT_MARK);
  });

  it("目标章不存在 / 已软删 → 404 OUTLINE_NODE_NOT_FOUND（不静默省略）", () => {
    const project = openProjectWithOutline();
    expect(() => buildFocusText(project, { annotation_review: { chapter_id: "ch-missing" } })).toThrow(
      /章不存在/,
    );
  });

  it("目标不是章（卷）→ 400 VALIDATION_ERROR", () => {
    const project = openProjectWithOutline();
    let caught: unknown;
    try {
      buildFocusText(project, { annotation_review: { chapter_id: "vol-1" } });
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(HttpError);
    expect((caught as HttpError).status).toBe(400);
  });

  it("resolveAnnotationReviewTarget：返回章名 / 编号前缀 / 正文快照（工具校验 quote 用）", () => {
    const project = openProjectWithOutline();
    upsertDocument(project.db, {
      ownerKind: "chapter",
      ownerId: "ch-1",
      content: JSON.stringify({ blocks: [] }),
      contentText: "正文原句甲。",
      now: T0,
    });

    const target = resolveAnnotationReviewTarget(project, "ch-1");
    expect(target).toEqual({
      chapterId: "ch-1",
      chapterTitle: "血夜",
      label: "第1卷第1章 ",
      chapterText: "正文原句甲。",
    });
  });

  it("从未写过正文的章：正文快照为空串（不是 undefined）", () => {
    const project = openProjectWithOutline();
    expect(resolveAnnotationReviewTarget(project, "ch-3").chapterText).toBe("");
  });
});
