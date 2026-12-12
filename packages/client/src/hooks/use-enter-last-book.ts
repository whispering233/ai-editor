import { useEffect } from "react";
import type { ProjectConfig } from "@whispering233/ai-editor-shared";
import { navigate, parseHashRoute } from "./use-route";
import { WORKSPACE_ENTRY_PATH } from "../lib/workspace";
import { useProjectStore } from "../stores/project";

export function shouldEnterLastBook(config: ProjectConfig | null, hash: string): boolean {
  return config !== null && parseHashRoute(hash).segments.length === 0;
}

export function useEnterLastBook(): void {
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (useProjectStore.getState().config === null) {
        await useProjectStore.getState().loadConfig();
      }
      if (cancelled) return;
      const config = useProjectStore.getState().config;
      if (config === null) return;
      if (shouldEnterLastBook(config, window.location.hash)) {
        navigate(WORKSPACE_ENTRY_PATH[config.kind]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);
}
