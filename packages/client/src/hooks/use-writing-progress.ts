// 写作页 / 悬浮面板共用的今日目标数据（`GET /writing-stats`；该端点的两个消费面）。
//
// 触发点由调用方给（写作页 = 进页 + 保存后节流；悬浮面板 = 可见 + 打开 + 保存后节流）；
// 本 hook 只负责「enabled / tick / projectId 变化时重拉」。**无定时器 / 轮询 / SSE**。
// 失败静默返回 `null`（不抛、不弹提示）：两处都是附带信息块，不拿错误条盖住主内容。
import { useEffect, useRef, useState } from "react";
import type { WritingStatsRes } from "@whispering233/ai-editor-shared";
import { getWritingStats } from "../lib/api";

export interface WritingProgressOptions {
  /** false = 目标关闭 / 未打开项目 / 面板不可见：不发请求、结果恒 `null` */
  enabled: boolean;
  /** 调用方 bump 即重新拉一次（节流判定在调用方，见 `shouldRefreshProgress`） */
  tick: number;
  /** 项目变化即重拉（悬浮面板常驻，不会因换页重挂） */
  projectId: string | null;
}

export interface WritingProgressSession {
  /** 服务端统计（未启用 / 未就绪 / 失败 = `null`） */
  stats: WritingStatsRes | null;
}

export function useWritingProgress({
  enabled,
  tick,
  projectId,
}: WritingProgressOptions): WritingProgressSession {
  const [stats, setStats] = useState<WritingStatsRes | null>(null);
  // 关掉 / 换触发点后丢弃在途响应（不让旧结果覆盖 `null`）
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
