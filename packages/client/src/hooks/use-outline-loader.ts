import { useCallback, useEffect, useState } from "react";
import { useProjectStore } from "../stores/project";

export interface OutlineLoader {
  reload: () => Promise<void>;
  retry: () => void;
}

export function useOutlineLoader({ withMetadata }: { withMetadata: boolean }): OutlineLoader {
  const outline = useProjectStore((s) => s.outline);
  const outlineLoading = useProjectStore((s) => s.outlineLoading);
  const outlineWithMetadata = useProjectStore((s) => s.outlineWithMetadata);
  const loadOutline = useProjectStore((s) => s.loadOutline);
  const [loadAttempted, setLoadAttempted] = useState(false);

  const reload = useCallback(
    () => loadOutline({ withMetadata }),
    [loadOutline, withMetadata],
  );

  useEffect(() => {
    if (outlineLoading) return;
    if (outline === null) {
      if (loadAttempted) return;
      setLoadAttempted(true);
      void reload();
      return;
    }
    if (withMetadata && !outlineWithMetadata) void reload();
  }, [outline, outlineLoading, outlineWithMetadata, loadAttempted, reload, withMetadata]);

  return { reload, retry: () => setLoadAttempted(false) };
}
