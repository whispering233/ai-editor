// 作品体检展示层 SSR 走查（仓库无 jsdom）：区块 / 严重级图标 / 引用 href / truncated / 空态。
// 数据投影的纯函数断言与视图断言放在同一文件，避免两张皮。
import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import type { DiagnosticsHealthRes } from "@whispering233/ai-editor-shared";
import { buildDiagnosticsSections } from "../../lib/diagnostics";
import { DiagnosticsView } from "./diagnostics-view";

const EMPTY: DiagnosticsHealthRes = {
  generatedAt: "2026-12-01T10:00:00Z",
  scanned: { entities: 0, relations: 0, chapters: 0, hooks: 0 },
  truncated: false,
  counts: { error: 0, warning: 0, total: 0 },
  groups: {
    entityIssues: [],
    relationConflicts: [],
    orphans: {
      unusedCharacters: [],
      unresolvedDeltas: [],
      danglingRelations: [],
      inconsistentSoftDeletes: [],
    },
    hookHealth: {
      currentChapter: null,
      activeCount: 0,
      stale: [],
      overdue: [],
      blockedChains: [],
      writtenUnresolved: [],
    },
  },
};

const FULL: DiagnosticsHealthRes = {
  ...EMPTY,
  scanned: { entities: 12, relations: 8, chapters: 3, hooks: 4 },
  counts: { error: 3, warning: 5, total: 8 },
  groups: {
    entityIssues: [
      {
        entityId: "char-1",
        entityType: "character",
        entityName: "甲",
        severity: "warning",
        field: "personality",
        description: "性格同时标注「勇敢」与「怯懦」",
      },
    ],
    relationConflicts: [
      {
        rule: "symmetric_missing",
        severity: "error",
        entityA: { id: "char-1", type: "character", name: "甲" },
        entityB: { id: "char-2", type: "character", name: "乙" },
        field: "relations",
        description: "「甲」对「乙」存在单向 ally 关系，反向缺失",
      },
    ],
    orphans: {
      unusedCharacters: [
        { id: "char-3", name: "丙", lastActiveChapter: null, severity: "warning", description: "从未出场" },
      ],
      unresolvedDeltas: [
        {
          id: "delta-1",
          nodeId: "ch-1",
          targetType: "character",
          targetId: "char-1",
          reason: "target_missing",
          severity: "warning",
          description: "目标端点不存在",
        },
      ],
      danglingRelations: [
        {
          id: "rel-1",
          sourceId: "char-1",
          targetId: "char-x",
          relationType: "ally",
          reason: "target_missing",
          severity: "error",
        },
      ],
      inconsistentSoftDeletes: [
        {
          kind: "relation",
          recordId: "rel-2",
          nodeId: null,
          endpointId: "char-9",
          severity: "error",
          description: "端点已软删但关系未级联",
        },
      ],
    },
    hookHealth: {
      currentChapter: 3,
      activeCount: 2,
      stale: [{ id: "hook-1", name: "密信", severity: "warning" }],
      overdue: [{ id: "hook-2", name: "旧约", severity: "warning" }],
      blockedChains: [
        {
          hookId: "hook-3",
          hookName: "后手",
          blockedBy: [{ id: "hook-1", name: "密信" }],
          severity: "warning",
        },
      ],
      writtenUnresolved: [
        {
          id: "hook-4",
          name: "身世",
          status: "progressing",
          expectedResolveNodeId: "ch-1",
          expectedResolveChapterNumber: 2,
          expectedResolveChapterTitle: "初见",
          severity: "warning",
        },
      ],
    },
  },
};

const html = (data: DiagnosticsHealthRes): string =>
  renderToString(<DiagnosticsView data={data} />).replace(/<!--[^>]*-->/g, "");

describe("buildDiagnosticsSections（展示投影）", () => {
  it("四区块固定顺序；孤立四类 / 伏笔四类全部成行", () => {
    const sections = buildDiagnosticsSections(FULL);
    expect(sections.map((section) => section.title)).toEqual(["关系矛盾", "档案矛盾", "孤立与幽灵", "伏笔健康"]);
    expect(sections.map((section) => section.rows.length)).toEqual([1, 1, 4, 4]);
  });

  it("引用路由：实体 / 章 / 伏笔；物理删除端点不给 chip", () => {
    const sections = buildDiagnosticsSections(FULL);
    const relation = sections[0]!.rows[0]!;
    expect(relation.refs.map((ref) => ref.to)).toEqual(["/characters/char-1", "/characters/char-2"]);
    const entity = sections[1]!.rows[0]!;
    expect(entity.refs[0]!.to).toBe("/characters/char-1");
    const orphans = sections[2]!.rows;
    expect(orphans[0]!.refs[0]!.to).toBe("/characters/char-3");
    expect(orphans[1]!.refs).toEqual([]); // unresolvedDeltas：无展示名
    expect(orphans[2]!.refs).toEqual([]); // danglingRelations：端点已物理删除
    expect(orphans[3]!.refs).toEqual([]); // inconsistentSoftDeletes：同样不伪造名字
    const written = sections[3]!.rows[3]!;
    expect(written.refs.map((ref) => ref.to)).toEqual(["/hooks/hook-4", "/outline/ch-1"]);
  });
});

describe("DiagnosticsView（SSR）", () => {
  it("四区块 + 严重级可访问名 + 引用 href + 摘要计数", () => {
    const out = html(FULL);
    for (const title of ["关系矛盾", "档案矛盾", "孤立与幽灵", "伏笔健康"]) expect(out).toContain(title);
    expect(out).toContain('aria-label="确定矛盾"');
    expect(out).toContain('aria-label="待确认"');
    expect(out).toContain('href="#/characters/char-1"');
    expect(out).toContain('href="#/hooks/hook-4"');
    expect(out).toContain('href="#/outline/ch-1"');
    expect(out).toContain("实体 12 · 关系 8 · 章 3 · 伏笔 4");
  });

  it("truncated → 显示结果可能不完整", () => {
    expect(html({ ...EMPTY, truncated: true })).toContain("达到扫描上限，结果可能不完整");
  });

  it("重拉失败保留旧结果：错误条 + 重试，空态内容仍在", () => {
    const out = renderToString(
      <DiagnosticsView data={EMPTY} error="网络请求失败" onRetry={() => {}} />,
    ).replace(/<!--[^>]*-->/g, "");
    expect(out).toContain("网络请求失败");
    expect(out).toContain("重 试"); // antd 两字按钮自动插入间距
    expect(out).toContain("当前规则集未发现问题");
  });

  it("全页空态：当前规则集未发现问题 + 不绝对化的说明", () => {
    const out = html(EMPTY);
    expect(out).toContain("当前规则集未发现问题");
    expect(out).toContain("体检只跑确定性规则，不等于全文审校");
  });

  it("部分命中：未命中的区块仍渲染并给「未命中」", () => {
    const data: DiagnosticsHealthRes = {
      ...EMPTY,
      counts: { error: 1, warning: 0, total: 1 },
      groups: {
        ...EMPTY.groups,
        relationConflicts: [FULL.groups.relationConflicts[0]!],
      },
    };
    const out = html(data);
    expect(out).toContain("关系矛盾");
    expect(out).toContain("未命中");
    expect(out.match(/未命中/g)?.length).toBe(3);
  });
});
