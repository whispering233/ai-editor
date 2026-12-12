import { useEffect, useRef } from "react";
import { useUiStore } from "../stores/ui";

export function useDataRefresh(onChange: () => void): void {
  const dataVersion = useUiStore((s) => s.dataVersion);
  const lastVersion = useRef(dataVersion);

  useEffect(() => {
    if (dataVersion === lastVersion.current) return;
    lastVersion.current = dataVersion;
    onChange();
  }, [dataVersion]);
}
