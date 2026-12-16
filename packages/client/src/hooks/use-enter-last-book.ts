import type { ProjectConfig } from "@whispering233/ai-editor-shared";
import { useCancellableEffect } from "./use-cancellable-effect";
import { navigate, parseHashRoute } from "./use-route";
import { WORKSPACE_ENTRY_PATH } from "../lib/workspace";
import { useProjectStore } from "../stores/project";

export function shouldEnterLastBook(config: ProjectConfig | null, hash: string): boolean {
  return config !== null && parseHashRoute(hash).segments.length === 0;
}

export function useEnterLastBook(): void {
  useCancellableEffect((isCancelled) => {
    void (async () => {
      if (useProjectStore.getState().config === null) {
        await useProjectStore.getState().loadConfig();
      }
      if (isCancelled()) return;
      const config = useProjectStore.getState().config;
      if (config === null) return;
      if (shouldEnterLastBook(config, window.location.hash)) {
        navigate(WORKSPACE_ENTRY_PATH[config.kind]);
      }
    })();
  }, []);
}
