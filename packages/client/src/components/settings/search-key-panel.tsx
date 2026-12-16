import { useState } from "react";
import type { ConfigFileName } from "@whispering233/ai-editor-shared/schemas";
import { messageOf } from "../../lib/error-messages";
import { useCancellableEffect } from "../../hooks/use-cancellable-effect";
import { Button, Input } from "antd";
import { getConfigFile, saveConfigFile, type ConfigFileText } from "../../lib/api";
import { CONFIG_STALE_MESSAGE, configFileChanged } from "../../lib/config-file";
import { composeSearchConfigText, parseSearchKey } from "../../lib/search-key";
import { useRegisterDirty } from "../../hooks/use-leave-guard";
import { useUiStore } from "../../stores/ui";
import { SectionCard } from "../ui/section-card";
import { FieldError } from "@/components/ui/field-error";
import { SettingsCardActions } from "./settings-card-actions";

export type ConfigFilePanelState<TReady extends object = Record<never, never>> =
  | { status: "loading" }
  | ({ status: "ready" } & TReady)
  | { status: "load-failed"; reason: string }
  | { status: "parse-failed"; reason: string };

export function useConfigFilePanelState<TReady extends object>(
  file: ConfigFileName,
  parse: (res: ConfigFileText) => { ok: true; data: TReady } | { ok: false; reason: string },
  onStart?: () => void,
) {
  const [state, setState] = useState<ConfigFilePanelState<TReady>>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  useCancellableEffect((isCancelled) => {
    setState({ status: "loading" });
    onStart?.();
    void (async () => {
      try {
        const res = await getConfigFile(file);
        if (isCancelled()) return;
        const parsed = parse(res);
        setState(parsed.ok ? { status: "ready", ...parsed.data } : { status: "parse-failed", reason: parsed.reason });
      } catch (err) {
        if (!isCancelled()) setState({ status: "load-failed", reason: messageOf(err, "读取失败，请重试") });
      }
    })();
  }, [attempt]);
  return { state, setState, reload: () => setAttempt((n) => n + 1) };
}

export type SearchKeyState = ConfigFilePanelState<{ loadedKey: string; loadedText: string }>;

export function ConfigFilePanelStatus({
  state, file, target, showLoading, parseVerb = "无法读取：", className,
}: {
  state: ConfigFilePanelState; file: string; target: string;
  showLoading?: boolean; parseVerb?: string; className?: string;
}) {
  if (showLoading === true && state.status === "loading") return <p className="text-xs text-muted-foreground">读取中…</p>;
  if (state.status === "load-failed") return <FieldError className={className}>读取 {file} 失败：{state.reason}</FieldError>;
  if (state.status === "parse-failed") return <FieldError className={className}>{file} {parseVerb}{state.reason} —— 请在下方「本机配置文件 → {target}」里修复后再试。</FieldError>;
  return null;
}

export function searchKeyDirty(state: SearchKeyState, draft: string): boolean {
  return state.status === "ready" && draft.trim() !== state.loadedKey.trim();
}

export interface SearchKeyFormProps {
  state: SearchKeyState;
  draft: string;
  saving: boolean;
  saveError: string | null;
  onDraftChange(value: string): void;
  onSave(): void;
  onReload(): void;
}

export function SearchKeyForm({ state, draft, saving, saveError, onDraftChange, onSave, onReload }: SearchKeyFormProps) {
  const dirty = searchKeyDirty(state, draft);
  const editable = state.status === "ready";

  return (
    <SectionCard
      title="联网搜索"
      action={
        <SettingsCardActions reloadDisabled={state.status === "loading"} onClick={onReload}>
          <Button type="primary" size="small" loading={saving} disabled={!dirty || saving} onClick={onSave}>
            保存
          </Button>
        </SettingsCardActions>
      }
    >
      <div className="flex-1">
        <Input.Password
          value={draft}
          disabled={!editable}
          placeholder={
            state.status === "ready" ? "未配置（留空 = 关闭联网搜索）" : state.status === "loading" ? "读取中…" : ""
          }
          onChange={(e) => onDraftChange(e.target.value)}
          onPressEnter={() => {
            if (dirty && !saving) onSave();
          }}
          aria-label="联网搜索 API key"
        />
      </div>

      <ConfigFilePanelStatus className="mt-1" state={state} file="search.json" target="搜索凭据" parseVerb="现在是 " />
      {saveError !== null && <FieldError className="mt-1">{saveError}</FieldError>}

      <p className="mt-2 text-xs text-muted-foreground">
        key 只存本机 ~/.ai-editor/search.json；搜索按次计费，与对话用的模型 key 是两份独立配置。未配置时联网搜索工具会报错并指回这里。
      </p>
    </SectionCard>
  );
}

export function SearchKeyPanel() {
  const showToast = useUiStore((s) => s.showToast);
  const [draft, setDraft] = useState("");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const { state, setState, reload } = useConfigFilePanelState<{ loadedKey: string; loadedText: string }>(
    "search.json",
    (res) => {
      const parsed = parseSearchKey(res.content);
      if (!parsed.ok) return { ok: false, reason: parsed.reason };
      setDraft(parsed.apiKey);
      return { ok: true, data: { loadedKey: parsed.apiKey, loadedText: res.content } };
    },
    () => setSaveError(null),
  );

  useRegisterDirty(searchKeyDirty(state, draft));

  async function handleSave(): Promise<void> {
    if (saving || state.status !== "ready") return;
    setSaving(true);
    setSaveError(null);
    try {
      const current = await getConfigFile("search.json");
      if (configFileChanged(state.loadedText, current.content)) {
        setSaveError(CONFIG_STALE_MESSAGE);
        return;
      }
      const text = composeSearchConfigText(draft);
      await saveConfigFile("search.json", text);
      const saved = draft.trim();
      setDraft(saved);
      setState({ status: "ready", loadedKey: saved, loadedText: text });
      showToast("已保存，立即生效");
    } catch (err) {
      setSaveError(messageOf(err, "保存失败，请重试"));
    } finally {
      setSaving(false);
    }
  }

  async function requestReload(): Promise<void> {
    if (searchKeyDirty(state, draft)) {
      const ok = await useUiStore.getState().confirm({
        title: "重新读取会丢弃未保存的修改",
        description: "联网搜索表单有未保存的修改，重新读取后这些修改会丢失。",
        danger: true,
      });
      if (!ok) return;
    }
    reload();
  }

  return (
    <SearchKeyForm
      state={state}
      draft={draft}
      saving={saving}
      saveError={saveError}
      onDraftChange={setDraft}
      onSave={() => void handleSave()}
      onReload={() => void requestReload()}
    />
  );
}
