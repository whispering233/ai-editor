import { useEffect, useState } from "react";
import { Button, Input } from "antd";
import { ApiError, getPiConfigDir, setPiConfigDir } from "../../lib/api";
import { useRegisterDirty } from "../../hooks/use-leave-guard";
import { desktopBridge } from "../../lib/desktop";
import { useUiStore } from "../../stores/ui";
import { SectionCard } from "../ui/section-card";

export function PiDirPanel() {
  const showToast = useUiStore((s) => s.showToast);
  const bridge = desktopBridge();
  const [dir, setDir] = useState<string | null>(null);
  const [defaultDir, setDefaultDir] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void getPiConfigDir()
      .then((res) => {
        setDir(res.dir);
        setDefaultDir(res.defaultDir);
        setDraft(res.dir);
      })
      .catch(() => showToast("读取 pi 配置目录失败", "error"));
  }, [showToast]);

  async function save(next: string): Promise<void> {
    const trimmed = next.trim();
    if (trimmed === "" || saving) return;
    setSaving(true);
    try {
      const res = await setPiConfigDir(trimmed);
      setDir(res.dir);
      setDraft(res.dir);
      showToast("已切换 pi 配置目录，立即生效");
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "保存失败，请重试", "error");
    } finally {
      setSaving(false);
    }
  }

  async function browse(): Promise<void> {
    if (bridge === null) return;
    const picked = await bridge.pickDirectory();
    if (picked !== null && picked !== "") setDraft(picked);
  }

  const dirty = dir !== null && draft.trim() !== dir;
  useRegisterDirty(dirty);

  return (
    <SectionCard
      title="pi 配置目录"
      action={
        <Button
          type="primary"
          size="small"
          loading={saving}
          disabled={!dirty || draft.trim() === ""}
          onClick={() => void save(draft)}
        >
          保存
        </Button>
      }
    >
      <div className="flex items-center gap-2">
        <div className="flex-1">
          <Input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onPressEnter={() => void save(draft)}
            placeholder="加载中…"
            aria-label="pi 配置目录"
          />
        </div>
        {bridge !== null && (
          <Button size="small" disabled={saving} onClick={() => void browse()}>
            浏览…
          </Button>
        )}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Button
          size="small"
          disabled={defaultDir === null || saving || draft === defaultDir}
          onClick={() => {
            if (defaultDir !== null) {
              setDraft(defaultDir);
              void save(defaultDir);
            }
          }}
        >
          恢复默认
        </Button>
        <span className="text-xs text-muted-foreground">
          默认：{defaultDir ?? "…"}（与 pi CLI 的 ~/.pi/agent 相互隔离）
        </span>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        凭据、模型目录、运行参数都存在这个目录里；换目录后模型与凭据立即从新目录读取。目录不存在会自动创建。
      </p>
    </SectionCard>
  );
}