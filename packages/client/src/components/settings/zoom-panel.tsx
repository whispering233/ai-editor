import { useEffect, useState } from "react";
import { Button } from "antd";
import { MinusOutlined, PlusOutlined } from "@ant-design/icons";
import { SectionCard } from "../ui/section-card";
import { desktopBridge, type ZoomIntent, type ZoomState } from "../../lib/desktop";

export function ZoomControl({
  state,
  onStep,
}: {
  state: ZoomState | null;
  onStep: (intent: ZoomIntent) => void;
}) {
  const ready = state !== null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        aria-label="缩小界面"
        icon={<MinusOutlined />}
        disabled={!ready || state.atMin}
        onClick={() => onStep("out")}
      />
      <span aria-live="polite" className="min-w-12 text-center text-sm tabular-nums">
        {ready ? `${state.percent}%` : "读取中…"}
      </span>
      <Button
        aria-label="放大界面"
        icon={<PlusOutlined />}
        disabled={!ready || state.atMax}
        onClick={() => onStep("in")}
      />
      <Button aria-label="恢复 100%" disabled={!ready || state.atDefault} onClick={() => onStep("reset")}>
        恢复 100%
      </Button>
    </div>
  );
}

export function ZoomPanel() {
  const bridge = desktopBridge();
  const [state, setState] = useState<ZoomState | null>(null);

  useEffect(() => {
    if (bridge === null) return;
    let pushed = false;
    const off = bridge.onZoomChanged((next) => {
      pushed = true;
      setState(next);
    });
    void bridge.getZoomState().then((initial) => {
      if (!pushed) setState(initial);
    });
    return off;
  }, [bridge]);

  if (bridge === null) return null;
  return (
    <SectionCard title="界面缩放">
      <ZoomControl state={state} onStep={(intent) => void bridge.setZoom(intent)} />
      <p className="mt-1 text-xs text-muted-foreground">缩放作用于整个界面；正文字号另由写作设置决定。</p>
    </SectionCard>
  );
}
