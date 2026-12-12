import { useEffect, useRef, useState } from "react";
import type { WritingStatsRes } from "@whispering233/ai-editor-shared";
import { getWritingStats } from "../lib/api";

export interface WritingProgressOptions {
  enabled: boolean;
  tick: number;
  projectId: string | null;
}

export interface WritingProgressSession {
  stats: WritingStatsRes | null;
}

export function useWritingProgress({
  enabled,
  tick,
  projectId,
}: WritingProgressOptions): WritingProgressSession {
  const [stats, setStats] = useState<WritingStatsRes | null>(null);
  const seqRef = useRef(0);

  useEffect(() => {
    const seq = ++seqRef.current;
    if (!enabled) {
      setStats(null);
      return;
    }
    getWritingStats().then(
      (res) => {
        if (seqRef.current === seq) setStats(res);
      },
      () => {
        if (seqRef.current === seq) setStats(null);
      },
    );
  }, [enabled, tick, projectId]);

  return { stats };
}
