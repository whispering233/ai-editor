import { useCallback, useEffect, useRef, useState } from "react";
import { Tabs } from "antd";
import { PageHeader } from "@/components/ui/page-header";
import { BackupSection } from "../components/settings/backup-section";
import { LibraryLocationPanel } from "../components/settings/library-location-panel";
import { LlmSection } from "../components/settings/llm-section";
import { PiConfigSection } from "../components/settings/pi-config-section";
import { ProjectRulesSection } from "../components/settings/project-rules-section";
import { ShortcutsSection } from "../components/settings/shortcuts-section";
import { ZoomPanel } from "../components/settings/zoom-panel";
import { desktopBridge } from "../lib/desktop";
import { LeaveGuardContext, type DirtyReporter } from "../hooks/use-leave-guard";
import { useUnsavedGuard } from "../hooks/use-unsaved-guard";
import { useCloudStore } from "../stores/cloud";
import { useUiStore } from "../stores/ui";

type TabKey = "general" | "llm" | "advanced" | "rules" | "backup" | "shortcuts";

export default function Settings() {
  const [tab, setTab] = useState<TabKey>("llm");
  const pendingPane = useCloudStore((s) => s.pendingSettingsPane);
  const bridge = desktopBridge();

  const dirtySourcesRef = useRef(new Set<symbol>());
  const [anyDirty, setAnyDirty] = useState(false);
  const reportDirty = useCallback<DirtyReporter>((token, dirty) => {
    const sources = dirtySourcesRef.current;
    if (dirty === sources.has(token)) return;
    if (dirty) sources.add(token);
    else sources.delete(token);
    setAnyDirty(sources.size > 0);
  }, []);

  async function askBeforeLeave(): Promise<boolean> {
    if (!anyDirty) return true;
    return useUiStore.getState().confirm({
      title: "放弃未保存的修改？",
      description: "设置页有尚未保存的修改，离开后将丢失",
    });
  }
  useUnsavedGuard(anyDirty, askBeforeLeave);

  useEffect(() => {
    if (pendingPane === "cloud") setTab("backup");
  }, [pendingPane]);

  return (
    <LeaveGuardContext.Provider value={reportDirty}>
      <section>
        <PageHeader title="设置" divider={false} className="mb-3" />
        <Tabs
          activeKey={tab}
          onChange={(key) => setTab(key as TabKey)}
          items={[
            ...(bridge !== null
              ? [
                  {
                    key: "general",
                    label: "通用",
                    children: (
                      <div className="flex flex-col gap-3">
                        <ZoomPanel />
                        <LibraryLocationPanel />
                      </div>
                    ),
                  },
                ]
              : []),
            { key: "llm", label: "AI 模型", children: <LlmSection /> },
            { key: "advanced", label: "高级", children: <PiConfigSection /> },
            { key: "rules", label: "项目规则", children: <ProjectRulesSection /> },
            { key: "backup", label: "备份", children: <BackupSection /> },
            { key: "shortcuts", label: "快捷键", children: <ShortcutsSection /> },
          ]}
        />
      </section>
    </LeaveGuardContext.Provider>
  );
}
