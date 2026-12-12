import { useEffect, useRef, useState } from "react";
import { Button, Input, Segmented } from "antd";
import { ReloadOutlined } from "@ant-design/icons";
import type { ConfigFileName } from "@whispering233/ai-editor-shared/schemas";
import { ApiError, getConfigFile, saveConfigFile } from "../../lib/api";
import { CONFIG_STALE_MESSAGE, configFileChanged } from "../../lib/config-file";
import {
  fileDirty,
  fileEdited,
  fileFailed,
  fileLoaded,
  fileLoading,
  fileReloaded,
  fileSaveFailed,
  fileSaved,
  stateOf,
  type FileState,
  type FileStateMap,
} from "../../lib/config-file-draft";
import { CONFIG_FILE_ENTRIES, configFileEntry } from "../../lib/config-files";
import { useRegisterDirty } from "../../hooks/use-leave-guard";
import { useUiStore } from "../../stores/ui";
import { SectionCard } from "../ui/section-card";
import { FieldError } from "@/components/ui/field-error";

function messageOf(err: unknown, fallback: string): string {
  return err instanceof ApiError ? err.message : fallback;
}

export function ConfigFileEditor() {
  const showToast = useUiStore((s) => s.showToast);
  const [active, setActive] = useState<ConfigFileName>("auth.json");
  const [files, setFiles] = useState<FileStateMap>({});
  const [saving, setSaving] = useState(false);

  const filesRef = useRef<FileStateMap>(files);
  filesRef.current = files;

  const state = stateOf(files, active);
  const entry = configFileEntry(active);
  const dirty = fileDirty(state);
  useRegisterDirty(Object.values(files).some(fileDirty));

  function update(name: ConfigFileName, fn: (prev: FileState) => FileState): void {
    setFiles((prev) => ({ ...prev, [name]: fn(stateOf(prev, name)) }));
  }

  useEffect(() => {
    const slot = stateOf(filesRef.current, active);
    if (slot.status === "ready" || slot.status === "loading") return;
    update(active, fileLoading);
    let cancelled = false;
    void getConfigFile(active)
      .then((res) => {
        if (cancelled) return;
        update(active, (prev) => fileLoaded(prev, { exists: res.exists, content: res.content }));
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        update(active, (prev) => fileFailed(prev, messageOf(err, "读取失败，请重试")));
      });
    return () => {
      cancelled = true;
    };
  }, [active]);

  async function handleSave(): Promise<void> {
    if (saving || !dirty) return;
    setSaving(true);
    try {
      const current = await getConfigFile(active);
      if (configFileChanged(state.saved, current.content)) {
        update(active, (prev) => fileSaveFailed(prev, CONFIG_STALE_MESSAGE));
        return;
      }
      await saveConfigFile(active, state.draft);
      update(active, fileSaved);
      showToast(`${active} 已保存，立即生效`);
    } catch (err) {
      update(active, (prev) => fileSaveFailed(prev, messageOf(err, "保存失败，请重试")));
    } finally {
      setSaving(false);
    }
  }

  async function requestReload(): Promise<void> {
    if (dirty) {
      const ok = await useUiStore.getState().confirm({
        title: "重新读取会丢弃未保存的修改",
        description: `「${active}」有未保存的修改，重新读取后这些修改会丢失。`,
        danger: true,
      });
      if (!ok) return;
    }
    update(active, fileLoading);
    try {
      const res = await getConfigFile(active);
      update(active, () => fileReloaded({ exists: res.exists, content: res.content }));
    } catch (err) {
      update(active, (prev) => fileFailed(prev, messageOf(err, "读取失败，请重试")));
    }
  }

  return (
    <SectionCard
      title="本机配置文件"
      action={
        <div className="flex items-center gap-1">
          <Button
            color="default"
            variant="text"
            size="small"
            icon={<ReloadOutlined />}
            aria-label="重新读取"
            title="重新读取"
            disabled={state.status === "loading"}
            onClick={() => void requestReload()}
          />
          <Button
            type="primary"
            size="small"
            loading={saving}
            disabled={!dirty || state.status !== "ready"}
            onClick={() => void handleSave()}
          >
            保存
          </Button>
        </div>
      }
    >
      <Segmented
        block
        size="small"
        value={active}
        onChange={(value) => setActive(value as ConfigFileName)}
        options={CONFIG_FILE_ENTRIES.map((item) => ({ label: item.label, value: item.name }))}
      />
      <p className="mt-2 text-xs text-muted-foreground">{entry?.hint}</p>
      <div className="mt-1 flex items-center gap-2 text-xs">
        <span className="font-mono text-muted-foreground">{active}</span>
        {state.status === "ready" && !state.exists && <span className="text-muted-foreground">文件不存在，保存即创建</span>}
        {dirty && <span className="text-muted-foreground">未保存</span>}
      </div>
      <div className="mt-2 font-mono text-xs">
        <Input.TextArea
          value={state.draft}
          rows={14}
          spellCheck={false}
          disabled={state.status !== "ready"}
          placeholder={state.status === "ready" ? "" : "读取中…"}
          onChange={(e) => update(active, (prev) => fileEdited(prev, e.target.value))}
          aria-label={`${active} 内容`}
        />
      </div>
      {state.error !== null && <FieldError className="mt-1">{state.error}</FieldError>}
      <p className="mt-2 text-xs text-muted-foreground">
        凭据以明文存在这些文件里（只在本机回传，不进日志 / 备份 / 云端）。保存后立即生效，不需要重启。
      </p>
    </SectionCard>
  );
}
