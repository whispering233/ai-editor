import { useEffect, useState } from "react";
import { useCancellableEffect } from "./use-cancellable-effect";
import { desktopBridge, type AboutInfo } from "../lib/desktop";

export interface AboutRequest {
  open: boolean;
  setOpen: (open: boolean) => void;
  info: AboutInfo | null;
  infoError: string | null;
}

export function useAboutRequest(): AboutRequest {
  const [open, setOpen] = useState(false);
  const [info, setInfo] = useState<AboutInfo | null>(null);
  const [infoError, setInfoError] = useState<string | null>(null);

  useEffect(() => {
    const bridge = desktopBridge();
    if (bridge === null) return;
    return bridge.onOpenAbout(() => setOpen(true));
  }, []);

  useCancellableEffect((isCancelled) => {
    if (!open) return;
    const bridge = desktopBridge();
    if (bridge === null) return;
    void bridge
      .getAboutInfo()
      .then((next) => {
        if (isCancelled()) return;
        setInfo(next);
        setInfoError(null);
      })
      .catch((err: unknown) => {
        if (isCancelled()) return;
        setInfoError(err instanceof Error ? err.message : String(err));
      });
  }, [open]);

  return { open, setOpen, info, infoError };
}