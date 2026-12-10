// 自制 hash 路由：解析 location.hash（形如 "#/outline"、"#/characters/char-abc"）为结构化路由。
// 路由表（一级化）：#/、#/overview、#/outline[/:nodeId]、#/canvas、#/deduction/session/:id、#/deduction/draft/:id、
// #/characters[/:id]、#/setting[/:id]、#/locations[/:id]、#/relations、#/hooks[/:id]、#/timeline[/:id]、#/timepoints/:id、#/references[/:id]、
// #/writing[/:chapterId]（旧 #/manuscript/:chapterId 由 `main.ts` 的 `ReplaceTo` 重定向，入表仅为不被当成未知 hash 回退 #/）、#/reading[/:chapterId]、#/stats、#/analysis、#/trash、#/preferences、#/debug。
// 练习工作区五页：#/author、#/works、#/style、#/practice[/:sampleId]、#/free[/:pieceId]（守卫见 lib/workspace-route-guard.ts）。
import { useEffect, useState } from "react";

/** 路由结构：path 为归一化路径（如 "/entities/character"），segments 为分段数组 */
export interface Route {
  path: string;
  segments: string[];
 /** 是否为未知 hash 回退（解析与 URL 均回退到 #/） */
  isFallback: boolean;
}

/** 已知路由首段（根路由 "" 由空 segments 表达；#/chat 已移除）：characters/setting/locations/relations/timepoints/preferences 为新段；
 * practice / author / works / style / free = 练习工作区五页（`60-practice.md` §9）；entities/settings 仍属已知段——仅作旧址重定向，避免老书签被误判回退；
 * writing / reading = 写作 / 阅读页一级段；canvas = 大纲画布（无深链、选中态不进 URL）；deduction = 剧情推演（`session/:id` / `draft/:id`，
 * 中段是判别键，不是第二套解析）。 */
export const KNOWN_ROUTE_SEGMENTS = [
  "writing",
  "reading",
  "outline",
  "canvas",
  "deduction",
  "overview",
  "entities",
  "characters",
  "setting",
  "locations",
  "relations",
  "hooks",
  "timeline",
  "timepoints",
  "references",
  "manuscript",
  "stats",
  "analysis",
  "health",
  "trash",
  "settings",
  "preferences",
  "debug",
  "author",
  "works",
  "style",
  "practice",
  "free",
] as const;

/**
 * 解析 hash 为 Route（纯函数，可单测）：
 * - 空 hash / "#/" → 根路由（Dashboard）
 * - 未知首段 → 回退根路由（「未知 hash 回退 #/」）
 */
export function parseHashRoute(hash: string): Route {
  const raw = hash.replace(/^#/, "").replace(/^\/+/, "");
 // 过滤空段：尾斜杠（如 #/entities/character/）不产生空 id 段（T7.2）
  const segments = raw === "" ? [] : raw.split("/").filter((s) => s !== "");
 // 首段回退判定（宽容解释）：已知首段集合之外的 hash 一律回退根路由
  const isFallback =
    segments.length > 0 && !(KNOWN_ROUTE_SEGMENTS as readonly string[]).includes(segments[0]);
  if (isFallback) return { path: "/", segments: [], isFallback: true };
  return { path: `/${segments.join("/")}`, segments, isFallback: false };
}

/** 监听 hashchange 的 React hook；未知 hash 同时将 URL 拉回 #/ */
export function useHashRoute(): Route {
  const [route, setRoute] = useState<Route>(() => parseHashRoute(window.location.hash));

  useEffect(() => {
    const normalize = () => {
      const next = parseHashRoute(window.location.hash);
      setRoute(next);
 // 未知 hash 回退 #/（replace 避免污染历史记录）
      if (next.isFallback && window.location.hash !== "#/") {
        window.location.replace("#/");
      }
    };
    window.addEventListener("hashchange", normalize);
 // 初始加载兜底：hashchange 不会在挂载时触发，直接检查一次（T7.2）
    normalize();
    return () => window.removeEventListener("hashchange", normalize);
  }, []);

  return route;
}

/** 导航辅助（导航统一走 <a href="#/..."> 或 navigate(path)） */
export function navigate(path: string): void {
  const target = path.startsWith("#") ? path : `#${path.startsWith("/") ? path : `/${path}`}`;
  if (window.location.hash !== target) {
    window.location.hash = target;
  }
}
