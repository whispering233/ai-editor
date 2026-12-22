import { useEffect, useState } from "react";

export interface Route {
  path: string;
  segments: string[];
  isFallback: boolean;
}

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
  "copy",
] as const;

export function parseHashRoute(hash: string): Route {
  const raw = hash.replace(/^#/, "").replace(/^\/+/, "");
  const segments = raw === "" ? [] : raw.split("/").filter((s) => s !== "");
  const isFallback =
    segments.length > 0 && !(KNOWN_ROUTE_SEGMENTS as readonly string[]).includes(segments[0]);
  if (isFallback) return { path: "/", segments: [], isFallback: true };
  return { path: `/${segments.join("/")}`, segments, isFallback: false };
}

export function useHashRoute(): Route {
  const [route, setRoute] = useState<Route>(() => parseHashRoute(window.location.hash));

  useEffect(() => {
    const normalize = () => {
      const next = parseHashRoute(window.location.hash);
      setRoute(next);
      if (next.isFallback && window.location.hash !== "#/") {
        window.location.replace("#/");
      }
    };
    window.addEventListener("hashchange", normalize);
    normalize();
    return () => window.removeEventListener("hashchange", normalize);
  }, []);

  return route;
}

export function navigate(path: string): void {
  const target = path.startsWith("#") ? path : `#${path.startsWith("/") ? path : `/${path}`}`;
  if (window.location.hash !== target) {
    window.location.hash = target;
  }
}
