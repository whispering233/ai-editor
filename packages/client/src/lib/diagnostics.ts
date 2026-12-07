// 作品体检页的展示投影（纯函数；SSR 测试直接覆盖，不在 JSX 里拼判断）。
//
// 输入 = 端点响应 `DiagnosticsHealthRes`；输出 = 四个固定区块 + 每行统一形状：
// - 严重级只用于图标 / 字色，不把 `severity` 这个词暴露给用户；
// - 引用统一成 `{ label, to }`，路由由 `entityDetailPath` / `#/outline/:id` / `#/hooks/:id` 派生；
// - 物理删除的端点（danglingRelations）不给引用 chip（名字取不到，不伪造）；
// - 区块顺序固定 = 关系矛盾 / 档案矛盾 / 孤立与幽灵 / 伏笔健康；空块保留（「检查跑过了」的信号）。

import type { DiagnosticsHealthRes, DiagnosticsSeverity } from "@whispering233/ai-editor-shared";
import { entityDetailPath } from "./entity-paths";

/** 用户侧严重级文案（可访问名用；不出现「severity」这类设计侧词） */
export const DIAGNOSTICS_SEVERITY_LABEL: Readonly<Record<DiagnosticsSeverity, string>> = {
  error: "确定矛盾",
  warning: "待确认",
};

export interface DiagnosticsRef {
  label: string;
  /** 不含 `#`（RefChip 负责补 hash） */
  to: string;
}

export interface DiagnosticsRow {
  key: string;
  severity: DiagnosticsSeverity;
  description: string;
  refs: DiagnosticsRef[];
}

export type DiagnosticsSectionKey = "relations" | "entities" | "orphans" | "hooks";

export interface DiagnosticsSection {
  key: DiagnosticsSectionKey;
  title: string;
  rows: DiagnosticsRow[];
}

const hookRef = (id: string, name: string): DiagnosticsRef => ({
  label: name,
  to: entityDetailPath("hook", id),
});

const chapterRef = (id: string, label: string): DiagnosticsRef => ({
  label,
  to: `/outline/${id}`,
});

/** 四个固定区块（顺序与文案 = DESIGN.md `diagnostics-page`） */
export function buildDiagnosticsSections(data: DiagnosticsHealthRes): DiagnosticsSection[] {
  const { groups } = data;

  const relations: DiagnosticsRow[] = groups.relationConflicts.map((item, index) => ({
    key: `relation:${item.rule}:${item.entityA.id}:${item.entityB.id}:${index}`,
    severity: item.severity,
    description: item.description,
    refs: [
      { label: item.entityA.name, to: entityDetailPath(item.entityA.type, item.entityA.id) },
      { label: item.entityB.name, to: entityDetailPath(item.entityB.type, item.entityB.id) },
    ],
  }));

  const entities: DiagnosticsRow[] = groups.entityIssues.map((item, index) => ({
    key: `entity:${item.entityId}:${item.field}:${index}`,
    severity: item.severity,
    description: item.description,
    refs: [{ label: item.entityName, to: entityDetailPath(item.entityType, item.entityId) }],
  }));

  const orphans: DiagnosticsRow[] = [
    ...groups.orphans.unusedCharacters.map((item) => ({
      key: `orphan:unused:${item.id}`,
      severity: item.severity,
      description: item.description,
      refs: [{ label: item.name, to: entityDetailPath("character", item.id) }],
    })),
    ...groups.orphans.unresolvedDeltas.map((item) => ({
      key: `orphan:delta:${item.id}`,
      severity: item.severity,
      description: item.description,
      // 触发节点 / 目标端点可能已删除，且没有展示名——不渲染引用 chip
      refs: [],
    })),
    ...groups.orphans.danglingRelations.map((item) => ({
      key: `orphan:relation:${item.id}`,
      severity: item.severity,
      description: `关系 ${item.sourceId} → ${item.targetId}（${item.relationType}）的端点已物理删除`,
      refs: [],
    })),
    ...groups.orphans.inconsistentSoftDeletes.map((item) => ({
      key: `orphan:soft-delete:${item.recordId}`,
      severity: item.severity,
      description: item.description,
      refs: [],
    })),
  ];

  const hooks: DiagnosticsRow[] = [
    ...groups.hookHealth.stale.map((item) => ({
      key: `hook:stale:${item.id}`,
      severity: item.severity,
      description: `「${item.name}」休眠超过半衰期，建议推进或回收`,
      refs: [hookRef(item.id, item.name)],
    })),
    ...groups.hookHealth.overdue.map((item) => ({
      key: `hook:overdue:${item.id}`,
      severity: item.severity,
      description: `「${item.name}」埋设已超过两倍半衰期，建议尽快回收`,
      refs: [hookRef(item.id, item.name)],
    })),
    ...groups.hookHealth.blockedChains.map((item) => ({
      key: `hook:blocked:${item.hookId}`,
      severity: item.severity,
      description: `「${item.hookName}」被${item.blockedBy.map((blocker) => `「${blocker.name}」`).join("、")}阻塞（依赖尚未回收）`,
      refs: [hookRef(item.hookId, item.hookName), ...item.blockedBy.map((blocker) => hookRef(blocker.id, blocker.name))],
    })),
    ...groups.hookHealth.writtenUnresolved.map((item) => ({
      key: `hook:written:${item.id}`,
      severity: item.severity,
      description: `「${item.name}」预计在「第${item.expectedResolveChapterNumber}章 ${item.expectedResolveChapterTitle}」回收，但该章已写正文仍未回收`,
      refs: [
        hookRef(item.id, item.name),
        chapterRef(
          item.expectedResolveNodeId,
          `第${item.expectedResolveChapterNumber}章 ${item.expectedResolveChapterTitle}`,
        ),
      ],
    })),
  ];

  return [
    { key: "relations", title: "关系矛盾", rows: relations },
    { key: "entities", title: "档案矛盾", rows: entities },
    { key: "orphans", title: "孤立与幽灵", rows: orphans },
    { key: "hooks", title: "伏笔健康", rows: hooks },
  ];
}
