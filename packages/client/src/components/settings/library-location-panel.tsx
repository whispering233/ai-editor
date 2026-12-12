import { useEffect, useState } from "react";
import { Button } from "antd";
import { SectionCard } from "../ui/section-card";
import { desktopBridge } from "../../lib/desktop";
import { useUiStore } from "../../stores/ui";

export function LibraryLocationPanel() {
  const bridge = desktopBridge();
  const [root, setRoot] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (bridge === null) return;
    void bridge.getLibraryRoot().then(setRoot);
  }, [bridge]);

  async function handleChange(): Promise<void> {
    if (bridge === null || busy) return;
    setBusy(true);
    try {
      const next = await bridge.changeLibraryRoot();
      if (next === null) useUiStore.getState().showToast("未更改书库位置");
    } finally {
      setBusy(false);
    }
  }

  return (
    <SectionCard
      title="书库位置"
      action={
        <Button loading={busy} onClick={() => void handleChange()}>
          更改…
        </Button>
      }
    >
      <p className="truncate text-sm" title={root ?? undefined}>
        {root ?? "读取中…"}
      </p>
      <p className="mt-1 text-xs text-muted-foreground">
        书籍、备份与对话历史都存放在这里；更改后应用会自动重启。
      </p>
    </SectionCard>
  );
}
