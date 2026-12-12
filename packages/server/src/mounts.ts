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
  path: string;
  routes: Hono;
  kind?: WorkspaceKind;
}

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
  { path: "/context", routes: contextRoutes },
  { path: "/proposal", routes: proposalRoutes, kind: "novel" },
  { path: "/practice", routes: practiceRoutes, kind: "practice" },
  { path: "/deduction", routes: deductionRoutes, kind: "novel" },
  { path: "/deduction", routes: deductionDraftRoutes, kind: "novel" },
];

export const KIND_GUARDED_MOUNTS = ROUTE_MOUNTS.filter(
  (mount, index, all) =>
    mount.kind !== undefined && all.findIndex((m) => m.path === mount.path) === index,
);