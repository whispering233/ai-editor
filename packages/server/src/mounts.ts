// 路由挂载表（唯一来源）：`index.ts` 的挂载与 `routes/kind-guard.test.ts` 的探针覆盖断言都从这里派生。
//
// 为什么要有这张表：此前组清单被手抄三份——`index.ts` 的 `app.use(...requireKind(...))` +
// `app.route(...)`、`kind-guard.test.ts` 的探针表、`middleware/kind.ts` 文件头的组名列表。
// 漂移已经实际发生：`index.ts` 有 12 个 `requireKind("novel")` 组，探针表只覆盖 9 个
// （漏 hook / proposal / deduction），`kind.ts` 的头注释也漏了 deduction。
//
// 约束：
// - **数组顺序 = 注册顺序**（Hono 按注册序匹配）；`/deduction` 的两条 route 必须相邻且顺序不变；
// - `kind` 缺省 = 通用组（不挂守卫）；带 `kind` 的组，守卫**先于**同前缀的 `app.route` 注册；
// - 同一前缀只挂一次守卫（两条 route 共享前缀时按「首个已挂前缀」去重）。
import type { Hono } from "hono";
import type { WorkspaceKind } from "@whispering233/ai-editor-shared";
import { chatRoutes } from "./routes/chat.js";
import { cloudRoutes } from "./routes/cloud.js";
import { contextRoutes } from "./routes/context.js";
import { deductionDraftRoutes } from "./routes/deduction-drafts.js";
import { deductionRoutes } from "./routes/deduction.js";
import { deltaRoutes } from "./routes/delta.js";
import { entityRoutes } from "./routes/entity.js";
import { hookRoutes } from "./routes/hook.js";
import { annotationRoutes } from "./routes/annotation.js";
import { manuscriptRoutes } from "./routes/manuscript.js";
import { namesRoutes } from "./routes/names.js";
import { outlineRoutes } from "./routes/outline.js";
import { practiceRoutes } from "./routes/practice.js";
import { projectRoutes } from "./routes/project.js";
import { proposalRoutes } from "./routes/proposal.js";
import { relationRoutes } from "./routes/relation.js";
import { settingsRoutes } from "./routes/settings.js";
import { trashRoutes } from "./routes/trash.js";
import { writingStatsRoutes } from "./routes/writing-stats.js";
import { analysisRoutes } from "./routes/analysis.js";
import { diagnosticsRoutes } from "./routes/diagnostics.js";
import { searchRoutes } from "./routes/search.js";

export interface RouteMount {
  /** 挂载前缀（相对 `API_BASE_PATH`），如 `"/outline"` */
  path: string;
  /** 挂到该前缀的 Hono 子应用 */
  routes: Hono;
  /** 工作区守卫；缺省 = 通用组（project / cloud / chat / settings） */
  kind?: WorkspaceKind;
}

/** 挂载表（顺序即注册顺序，勿排序） */
export const ROUTE_MOUNTS: RouteMount[] = [
  { path: "/settings", routes: settingsRoutes },
  { path: "/entity", routes: entityRoutes, kind: "novel" },
  { path: "/hook", routes: hookRoutes, kind: "novel" },
  { path: "/project", routes: projectRoutes },
  { path: "/outline", routes: outlineRoutes, kind: "novel" },
  { path: "/manuscript", routes: manuscriptRoutes, kind: "novel" },
  { path: "/annotation", routes: annotationRoutes, kind: "novel" },
  { path: "/writing-stats", routes: writingStatsRoutes, kind: "novel" },
  { path: "/analysis", routes: analysisRoutes, kind: "novel" },
  { path: "/diagnostics", routes: diagnosticsRoutes, kind: "novel" },
  { path: "/search", routes: searchRoutes, kind: "novel" },
  { path: "/names", routes: namesRoutes, kind: "novel" },
  { path: "/trash", routes: trashRoutes, kind: "novel" },
  { path: "/relation", routes: relationRoutes, kind: "novel" },
  { path: "/cloud", routes: cloudRoutes },
  { path: "/delta", routes: deltaRoutes, kind: "novel" },
  { path: "/chat", routes: chatRoutes },
  // 上下文报告：通用组（两种工作区都能看自己的会话；不挂 kind 守卫）
  { path: "/context", routes: contextRoutes },
  { path: "/proposal", routes: proposalRoutes, kind: "novel" },
  { path: "/practice", routes: practiceRoutes, kind: "practice" },
  { path: "/deduction", routes: deductionRoutes, kind: "novel" },
  // 副大纲与提升挂同一前缀（`/drafts` 与 `/sessions` 路径不重叠，Hono 按注册序匹配）
  { path: "/deduction", routes: deductionDraftRoutes, kind: "novel" },
];

/** 带工作区守卫的挂载（按前缀去重；`kind-guard.test.ts` 用它断言探针覆盖） */
export const KIND_GUARDED_MOUNTS = ROUTE_MOUNTS.filter(
  (mount, index, all) =>
    mount.kind !== undefined && all.findIndex((m) => m.path === mount.path) === index,
);