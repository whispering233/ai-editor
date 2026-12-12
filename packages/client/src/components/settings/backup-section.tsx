import { useEffect, useState } from "react";
import { Menu } from "antd";
import { AutoBackupPanel } from "./auto-backup-panel";
import { CloudBackupPanel } from "./cloud-backup-panel";
import { useCloudStore } from "../../stores/cloud";
import { confirmLeave } from "../../lib/leave-guard";

type BackupPanelKey = "auto" | "cloud";

const PANEL_ITEMS = [
  { key: "auto", label: "自动备份" },
  { key: "cloud", label: "云端备份" },
] as const;

export function BackupSection() {
  const [panel, setPanel] = useState<BackupPanelKey>("auto");
  const pendingPane = useCloudStore((s) => s.pendingSettingsPane);
  const consumePendingPane = useCloudStore((s) => s.consumePendingPane);

  useEffect(() => {
    if (pendingPane !== "cloud") return;
    setPanel("cloud");
    consumePendingPane();
  }, [pendingPane, consumePendingPane]);

  return (
    <div className="flex gap-4">
      <div className="w-40 shrink-0">
        <Menu
          mode="inline"
          selectedKeys={[panel]}
          onClick={({ key }) => {
            const next = key as BackupPanelKey;
            if (next === panel) return;
            void confirmLeave().then((ok) => {
              if (ok) setPanel(next);
            });
          }}
          items={PANEL_ITEMS.map((item) => ({ key: item.key, label: item.label }))}
        />
      </div>

      <div className="min-w-0 flex-1">
        {panel === "auto" ? <AutoBackupPanel /> : <CloudBackupPanel />}
      </div>
    </div>
  );
}
