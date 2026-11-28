// 参考资料工具测试
// 覆盖：search_references（标题/摘要返回 + type 分类过滤 + 软删不可见）/ get_entity 的 reference 分支
// （附 content = 投影文本，无块 JSON 片段）/ propose_create_reference（提案产出/不落库）
// / executor executeCreateReference（确认后写入参考实体 + 正文文档行（卡 12.9））
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { REFERENCE_EXCERPT_PREVIEW_CHARS } from "@whispering233/ai-editor-shared";
import type { ToolContext } from "../context.js";
import { closeDatabase, openDatabase, type Db } from "@whispering233/ai-editor-db";
import { createEntity, softDeleteEntity, upsertDocument } from "@whispering233/ai-editor-db";
import { runGetEntity } from "./query/entity.js";
import { REFERENCE_SNIPPET_WINDOW_CHARS, runSearchReferences } from "./query/reference.js";
import { buildProposeCreateReference, runProposeCreateReference } from "./proposal/reference.js";
import { executeCreateReference } from "./executor/reference.js";

let dir: string;
let db: Db;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ai-editor-tools-ref-"));
  db = openDatabase(join(dir, "data.db"));
});

afterEach(() => {
  closeDatabase(db);
  rmSync(dir, { recursive: true, force: true });
});

function makeCtx(): ToolContext {
  return { db, outlineDir: dir, projectId: "proj-test" };
}

describe("search_references", () => {
  it("返回匹配参考资料摘要列表（content 截断 120 字 + type 分类）", () => {
 // 卡 12.7a：正文真相在 document_records（data.content 不再被读）——摘要 content = content_text 投影
    const row = createEntity(db, {
      type: "reference",
      name: "五行相生摘抄",
      data: { type: "theory", tags: ["五行", "设定"] },
    });
    upsertDocument(db, {
      ownerKind: "reference",
      ownerId: row.id,
      content: "[]",
      contentText: "金生水、水生木……（长文省略）".repeat(40),
      now: "2026-08-01T00:00:00Z",
    });
    createEntity(db, { type: "reference", name: "灵感：主角觉醒", data: { type: "inspiration", tags: ["灵感"] } });

    const r = runSearchReferences(makeCtx(), { query: "五行" });
    expect(r.total).toBe(1);
    expect(r.items[0].name).toBe("五行相生摘抄");
    expect(r.items[0].summary?.type).toBe("theory");
    expect((r.items[0].summary?.content as string).length).toBeLessThanOrEqual(120);
 // 摘要来源 = 文档表投影（卡 12.9 核对；data.content 已不在读路径上）
    expect(r.items[0].summary?.content).toBe(("金生水、水生木……（长文省略）".repeat(40)).slice(0, 120));
  });

  it("type 分类过滤生效（summary.type 匹配）", () => {
    createEntity(db, { type: "reference", name: "A", data: { type: "theory" } });
    createEntity(db, { type: "reference", name: "B", data: { type: "inspiration" } });

    const r = runSearchReferences(makeCtx(), { query: "", type: "inspiration" });
    expect(r.total).toBe(1);
    expect(r.items[0].name).toBe("B");
  });

  it("软删参考资料不可见（查询工具默认过滤）", () => {
    const row = createEntity(db, { type: "reference", name: "C", data: { type: "material" } });
    softDeleteEntity(db, row.id, "2026-08-02T00:00:00Z");
    const r = runSearchReferences(makeCtx(), { query: "" });
    expect(r.total).toBe(0);
  });
});

describe("search_references body（正文命中面，2026-11）", () => {
  /** 参考资料（正文写进 document_records.content_text） */
  function makeReference(name: string, contentText?: string, data: Record<string, unknown> = {}): string {
    const row = createEntity(db, { type: "reference", name, data });
    if (contentText !== undefined) {
      upsertDocument(db, {
        ownerKind: "reference",
        ownerId: row.id,
        content: "[]",
        contentText,
        now: "2026-11-01T00:00:00Z",
      });
    }
    return row.id;
  }

  it("body: true → 名称未命中但正文命中的参考资料也列出，且带 snippet", () => {
    const bodyOnly = makeReference("摘抄三", "第一节：木曰曲直，火曰炎上。");
    makeReference("摘抄四", "无关内容");

    const r = runSearchReferences(makeCtx(), { query: "木曰曲直", body: true });
    expect(r.total).toBe(1);
    expect(r.items[0].id).toBe(bodyOnly);
    expect(r.items[0].snippet).toContain("木曰曲直");
  });

  it("不传 body → 正文命中不可见（只搜名字与标签，旧行为逐字保留）", () => {
    const bodyOnly = makeReference("摘抄三", "第一节：木曰曲直，火曰炎上。");
    const byName = makeReference("木曰曲直考", "无关内容");

    const r = runSearchReferences(makeCtx(), { query: "木曰曲直" });
    expect(r.total).toBe(1);
    expect(r.items[0].id).toBe(byName);
    expect(r.items[0]).not.toHaveProperty("snippet");
    expect(r.items.map((item) => item.id)).not.toContain(bodyOnly);
  });

  it("名称与正文同时命中 → 条目只出现一次（带 snippet）；无正文命中时行为与旧版一致", () => {
    const both = makeReference("五行摘抄", "金生水、水生木，五行相生。");
    const r = runSearchReferences(makeCtx(), { query: "五行", body: true });
    expect(r.items.map((item) => item.id)).toEqual([both]);
    expect(r.items[0].snippet).toContain("五行相生");

    const noBodyHit = runSearchReferences(makeCtx(), { query: "五行", body: false });
    expect(noBodyHit.items.map((item) => item.id)).toEqual([both]);
    expect(noBodyHit.items[0]).not.toHaveProperty("snippet");
  });

  it("snippet 窗宽 = REFERENCE_SNIPPET_WINDOW_CHARS（前后各取，两侧补省略号）", () => {
    const target = "命中词";
    const text = `${"前".repeat(REFERENCE_SNIPPET_WINDOW_CHARS + 10)}${target}${"后".repeat(REFERENCE_SNIPPET_WINDOW_CHARS + 10)}`;
    makeReference("长摘抄", text);

    const [item] = runSearchReferences(makeCtx(), { query: target, body: true }).items;
    expect(item.snippet).toBe(`…${"前".repeat(REFERENCE_SNIPPET_WINDOW_CHARS)}${target}${"后".repeat(REFERENCE_SNIPPET_WINDOW_CHARS)}…`);
  });

  it("软删参考资料即使正文命中也不出现（可见性以实体为准）", () => {
    const dropped = makeReference("已删摘抄", "木曰曲直");
    softDeleteEntity(db, dropped, "2026-11-02T00:00:00Z");
    expect(runSearchReferences(makeCtx(), { query: "木曰曲直", body: true }).total).toBe(0);
  });
});

describe("get_entity（reference 分支：卡 12.9）", () => {
  it("返回投影文本 content（非块 JSON 原文）；未写过正文 → 空串", () => {
    const withDoc = createEntity(db, { type: "reference", name: "五行摘抄", data: { type: "theory" } });
    upsertDocument(db, {
      ownerKind: "reference",
      ownerId: withDoc.id,
      content: JSON.stringify([
        { id: "r1", type: "heading", props: { level: 2 }, content: [{ type: "text", text: "五行摘抄" }] },
        { id: "r2", type: "paragraph", content: [{ type: "text", text: "木曰曲直" }] },
      ]),
      contentText: "## 五行摘抄\n\n木曰曲直",
      now: "2026-08-01T00:00:00Z",
    });
    const found = runGetEntity(makeCtx(), { type: "reference", id: withDoc.id });
    expect(found!.content).toBe("## 五行摘抄\n\n木曰曲直");
 // 响应里不得出现块 JSON 片段（块体只服务编辑器，不进模型上下文）
    const serialized = JSON.stringify(found);
    expect(serialized).not.toContain("paragraph");
    expect(serialized).not.toContain("text\":");

    const withoutDoc = createEntity(db, { type: "reference", name: "空条目" });
    expect(runGetEntity(makeCtx(), { type: "reference", id: withoutDoc.id })!.content).toBe("");
  });

  it("非 reference 类型不携带 content 字段（稀疏语义）", () => {
    const character = createEntity(db, { type: "character", name: "阿强" });
    expect("content" in runGetEntity(makeCtx(), { type: "character", id: character.id })!).toBe(false);
  });

  it("软删 / 不存在 → null（正文也不返回）", () => {
    const row = createEntity(db, { type: "reference", name: "待删" });
    softDeleteEntity(db, row.id, "2026-08-02T00:00:00Z");
    expect(runGetEntity(makeCtx(), { type: "reference", id: row.id })).toBeNull();
  });
});

describe("propose_create_reference", () => {
  it("产出提案（不落库）+ 摘要含标题分类；run 只返回 proposal_id/summary", () => {
    const ctx = makeCtx();
    const proposal = buildProposeCreateReference(ctx, { name: "江湖三要素", type: "theory", content: "恩怨、情仇、得失", tags: ["方法论"] });
    expect(proposal.type).toBe("propose_create_reference");
    expect(proposal.args).toMatchObject({ name: "江湖三要素", data: { type: "theory", content: "恩怨、情仇、得失", tags: ["方法论"] } });
    expect(proposal.references).toEqual([]); // 无引用对象
 // 不落库：无 reference 实体被创建
    const result = runProposeCreateReference(ctx, { name: "江湖三要素", type: "theory", content: "x" });
    expect(result.proposal_id).toMatch(/^prop_/); // 随机运行时 id
    expect(typeof result.summary).toBe("string");
  });

  it("url 参数 → data.url（来源列唯一字段）", () => {
    const proposal = buildProposeCreateReference(makeCtx(), { name: "素材", url: "https://example.com/a" });
    expect((proposal.args.data as Record<string, unknown>).url).toBe("https://example.com/a");
  });

  it("url 为 null / 空串 / 纯空白 → data.url 缺席（不写脏值），预览也不带", () => {
    for (const url of [null, "", "   "]) {
      const proposal = buildProposeCreateReference(makeCtx(), { name: "素材", url });
      const data = proposal.args.data as Record<string, unknown>;
      expect("url" in data, String(url)).toBe(false);
      const preview = proposal.preview as { args: { data: Record<string, unknown> } };
      expect("url" in preview.args.data, String(url)).toBe(false);
    }
  });

  it("预览投影：正文只给首行截断（REFERENCE_EXCERPT_PREVIEW_CHARS），提案 args 仍是完整正文", () => {
    const longLine = "摘".repeat(REFERENCE_EXCERPT_PREVIEW_CHARS + 40);
    const content = `${longLine}\n第二行不该进预览`;
    const proposal = buildProposeCreateReference(makeCtx(), {
      name: "长摘录",
      type: "theory",
      url: "https://example.com/long",
      tags: ["灵感"],
      content,
    });
    // 预览 = 展示投影（自带 type/args：toProposalPayload 的 preview 是整体替换）
    const preview = proposal.preview as { type: string; args: Record<string, unknown> };
    expect(preview.type).toBe("propose_create_reference");
    const previewData = preview.args.data as Record<string, unknown>;
    expect(previewData).toMatchObject({ type: "theory", url: "https://example.com/long", tags: ["灵感"] });
    const excerpt = previewData.content as string;
    expect(excerpt.length).toBeLessThanOrEqual(REFERENCE_EXCERPT_PREVIEW_CHARS); // 总长含省略号不超上限
    expect(excerpt.endsWith("…")).toBe(true);
    expect(excerpt).not.toContain("第二行"); // 只取首行
    // 提案 args 不反向裁剪（确认执行用完整正文）
    expect((proposal.args.data as Record<string, unknown>).content).toBe(content);
  });
});

describe("executeCreateReference（确认后写入）", () => {
  /** 直查实体行 data（绕过端点自说自话） */
  function entityData(id: string): Record<string, unknown> {
    const row = db.prepare("SELECT data FROM entities WHERE id = ?").get(id) as { data: string };
    return JSON.parse(row.data) as Record<string, unknown>;
  }

  /** 直查文档行（owner_kind='reference'） */
  function docRow(id: string): { content: string; content_text: string } | undefined {
    return db
      .prepare("SELECT content, content_text FROM document_records WHERE owner_kind = 'reference' AND owner_id = ?")
      .get(id) as { content: string; content_text: string } | undefined;
  }

  it("纯文本摘录 → 段落块数组 + content_text = 块投影；entities.data 无 content（直查 SQLite）", () => {
    const ctx = makeCtx();
    const proposal = buildProposeCreateReference(ctx, {
      name: "素材库第一条",
      type: "摘抄",
      content: "第一行摘录\n\n第三行摘录",
      url: "https://example.com/a",
      tags: ["五行"],
    });
    const result = executeCreateReference(ctx, proposal);
    expect(result.id).toMatch(/^ref-/);

    expect(entityData(result.id!)).toEqual({ type: "摘抄", url: "https://example.com/a", tags: ["五行"] });
    const doc = docRow(result.id!);
    expect(doc).toBeDefined();
    expect(doc!.content_text).toBe("第一行摘录\n\n第三行摘录");
    const blocks = JSON.parse(doc!.content) as Array<{ type: string; content: Array<{ text: string }> }>;
    expect(blocks.map((b) => b.type)).toEqual(["paragraph", "paragraph", "paragraph"]);
    expect(blocks.map((b) => b.content.map((t) => t.text).join("")).join("\n")).toBe(doc!.content_text);
  });

  it("content_text 从块重算（不是提交原文）：单换行 → 空行分隔两段；单行原样", () => {
    const ctx = makeCtx();
    const twoLines = executeCreateReference(
      ctx,
      buildProposeCreateReference(ctx, { name: "两段摘录", content: "第一行\n第二行" }),
    );
    // 提交是单换行，投影是块间空行（与编辑器所见一致）；直落原文会让 AI 读到的文本与块投影不一致
    expect(docRow(twoLines.id!)!.content_text).toBe("第一行\n\n第二行");

    const single = executeCreateReference(
      ctx,
      buildProposeCreateReference(ctx, { name: "单行摘录", content: "单行" }),
    );
    expect(docRow(single.id!)!.content_text).toBe("单行");
  });

  it("未携带 content：实体照建、不落文档行（先建条目后写正文）；type 缺省 material", () => {
    const ctx = makeCtx();
    const proposal = buildProposeCreateReference(ctx, { name: "素材库第二条", type: undefined });
    const result = executeCreateReference(ctx, proposal);
    expect(result.id).toMatch(/^ref-/);
    expect(entityData(result.id!)).toEqual({ type: "material" }); // 缺省默认，且无遗留 content 键
    expect(docRow(result.id!)).toBeUndefined();
  });
});

