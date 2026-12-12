import { useEffect, useState } from "react";
import { Button, Input } from "antd";
import { ReloadOutlined } from "@ant-design/icons";
import { ApiError, getConfigFile, saveConfigFile } from "../../lib/api";
import { CONFIG_STALE_MESSAGE, configFileChanged } from "../../lib/config-file";
import { composeSearchConfigText, parseSearchKey } from "../../lib/search-key";
import { useRegisterDirty } from "../../hooks/use-leave-guard";
import { useUiStore } from "../../stores/ui";
import { SectionCard } from "../ui/section-card";
import { FieldError } from "@/components/ui/field-error";

export type SearchKeyState =
  | { status: "loading" }
  | { status: "ready"; loadedKey: string; loadedText: string }
  | { status: "load-failed"; reason: string }
  | { status: "parse-failed"; reason: string };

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

function messageOf(err: unknown, fallback: string): string {
  return err instanceof ApiError ? err.message : fallback;
}

export function SearchKeyForm({ state, draft, saving, saveError, onDraftChange, onSave, onReload }: SearchKeyFormProps) {
  const dirty = searchKeyDirty(state, draft);
  const editable = state.status === "ready";

  return (
    <SectionCard
      title="联网搜索"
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
            onClick={onReload}
          />
          <Button type="primary" size="small" loading={saving} disabled={!dirty || saving} onClick={onSave}>
            保存
          </Button>
        </div>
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

      {state.status === "load-failed" && (
        <FieldError className="mt-1">读取 search.json 失败：{state.reason}</FieldError>
      )}
      {state.status === "parse-failed" && (
        <FieldError className="mt-1">
          search.json 现在是 {state.reason} —— 请在下方「本机配置文件 → 搜索凭据」里修复后再试。
        </FieldError>
      )}
      {saveError !== null && <FieldError className="mt-1">{saveError}</FieldError>}

      <p className="mt-2 text-xs text-muted-foreground">
        key 只存本机 ~/.ai-editor/search.json；搜索按次计费，与对话用的模型 key 是两份独立配置。未配置时联网搜索工具会报错并指回这里。
      </p>
    </SectionCard>
  );
}

export function SearchKeyPanel() {
  const showToast = useUiStore((s) => s.showToast);
  const [state, setState] = useState<SearchKeyState>({ status: "loading" });
  const [draft, setDraft] = useState("");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useRegisterDirty(searchKeyDirty(state, draft));

  useEffect(() => {
    let cancelled = false;
    setState({ status: "loading" });
    setSaveError(null);
    void getConfigFile("search.json")
      .then((res) => {
        if (cancelled) return;
        const parsed = parseSearchKey(res.content);
        if (!parsed.ok) {
          setState({ status: "parse-failed", reason: parsed.reason });
          return;
        }
        setDraft(parsed.apiKey);
        setState({ status: "ready", loadedKey: parsed.apiKey, loadedText: res.content });
      })
      .catch((err: unknown) => {
        if (!cancelled) setState({ status: "load-failed", reason: messageOf(err, "读取失败，请重试") });
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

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
    setAttempt((n) => n + 1);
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
