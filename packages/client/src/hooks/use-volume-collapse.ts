import { useCallback, useState } from "react";

export interface VolumeCollapse {
  collapsed: Set<string>;
  toggleVolume: (volumeId: string) => void;
}

export function useVolumeCollapse(): VolumeCollapse {
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const toggleVolume = useCallback((volumeId: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(volumeId)) next.delete(volumeId);
      else next.add(volumeId);
      return next;
    });
  }, []);
  return { collapsed, toggleVolume };
}
