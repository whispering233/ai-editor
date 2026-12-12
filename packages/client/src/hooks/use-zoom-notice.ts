import { useEffect } from "react";
import { desktopBridge } from "../lib/desktop";
import { useUiStore } from "../stores/ui";

export function useZoomNotice(): void {
  useEffect(() => {
    const bridge = desktopBridge();
    if (bridge === null) return;
    return bridge.onZoomChanged((state) => {
      useUiStore.getState().showToast(`界面缩放 ${state.percent}%`, "info", "zoom");
    });
  }, []);
}
