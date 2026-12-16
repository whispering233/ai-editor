import { useState } from "react";
import { messageOf } from "../../lib/error-messages";
import { Button, InputNumber, Select } from "antd";
import { getConfigFile, saveConfigFile } from "../../lib/api";
import { CONFIG_STALE_MESSAGE, configFileChanged } from "../../lib/config-file";
import {
  HTTP_IDLE_TIMEOUT_MIN_MS,
  composeSettingsText,
  httpIdleTimeoutProblem,
  readRuntimeParams,
  type RuntimeParams,
} from "../../lib/runtime-params";
import { useUiStore } from "../../stores/ui";
import { useRegisterDirty } from "../../hooks/use-leave-guard";
import { SectionCard } from "../ui/section-card";
import { FieldError } from "@/components/ui/field-error";
import { SettingsCardActions } from "./settings-card-actions";
import {
  ConfigFilePanelStatus,
  useConfigFilePanelState,
  type ConfigFilePanelState,
} from "./search-key-panel";

export type RuntimeParamsState = ConfigFilePanelState<{ params: RuntimeParams; original: Record<string, unknown>; text: string }>;

export interface RuntimeParamsDraft {
  retryEnabled: boolean | undefined;
  compactionEnabled: boolean | undefined;
  httpIdleTimeoutMs: number | null;
}

function draftFrom(params: RuntimeParams): RuntimeParamsDraft {
  return {
    retryEnabled: params.retryEnabled,
    compactionEnabled: params.compactionEnabled,
    httpIdleTimeoutMs: params.httpIdleTimeoutMs ?? null,
  };
}

function paramsFrom(draft: RuntimeParamsDraft): RuntimeParams {
  return {
    retryEnabled: draft.retryEnabled,
    compactionEnabled: draft.compactionEnabled,
    httpIdleTimeoutMs: draft.httpIdleTimeoutMs ?? undefined,
  };
}

const TRI_STATE_OPTIONS = [
  { value: "default", label: "默认（跟随 pi）" },
  { value: "true", label: "启用" },
  { value: "false", label: "关闭" },
] as const;

function triStateValue(value: boolean | undefined): string {
  return value === undefined ? "default" : String(value);
}

function triStateFrom(value: string): boolean | undefined {
  return value === "default" ? undefined : value === "true";
}

export function runtimeParamsDirty(
  state: RuntimeParamsState,
  draft: RuntimeParamsDraft,
): boolean {
  if (state.status !== "ready") return false;
  const next = paramsFrom(draft);
  const loaded = state.params;
  return (
    next.retryEnabled !== loaded.retryEnabled ||
    next.compactionEnabled !== loaded.compactionEnabled ||
    next.httpIdleTimeoutMs !== loaded.httpIdleTimeoutMs
  );
}

export interface RuntimeParamsFormProps {
  state: RuntimeParamsState;
  draft: RuntimeParamsDraft;
  saving: boolean;
  saveError: string | null;
  validationError: string | null;
  onDraftChange(next: RuntimeParamsDraft): void;
  onSave(): void;
  onReload(): void;
}

export function RuntimeParamsForm({
  state,
  draft,
  saving,
  saveError,
  validationError,
  onDraftChange,
  onSave,
  onReload,
}: RuntimeParamsFormProps) {
  const editable = state.status === "ready";
  const dirty = runtimeParamsDirty(state, draft);

  return (
    <SectionCard
      title="运行参数"
      action={
        <SettingsCardActions onClick={onReload}>
          <Button type="primary" size="small" loading={saving} disabled={!dirty || saving} onClick={onSave}>
            保存
          </Button>
        </SettingsCardActions>
      }
    >
      <ConfigFilePanelStatus state={state} file="settings.json" target="运行参数" showLoading />

      <div className="flex flex-wrap items-start gap-3">
        <div className="flex flex-col gap-1">
          <span className="text-xs text-muted-foreground">重试启用</span>
          <Select
            size="small"
            value={triStateValue(draft.retryEnabled)}
            onChange={(value) => onDraftChange({ ...draft, retryEnabled: triStateFrom(value) })}
            disabled={!editable || saving}
            aria-label="重试启用"
            options={[...TRI_STATE_OPTIONS]}
            className="min-w-[152px]"
          />
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-xs text-muted-foreground">压缩启用</span>
          <Select
            size="small"
            value={triStateValue(draft.compactionEnabled)}
            onChange={(value) => onDraftChange({ ...draft, compactionEnabled: triStateFrom(value) })}
            disabled={!editable || saving}
            aria-label="压缩启用"
            options={[...TRI_STATE_OPTIONS]}
            className="min-w-[152px]"
          />
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-xs text-muted-foreground">出站空闲超时（ms）</span>
          <InputNumber
            size="small"
            value={draft.httpIdleTimeoutMs}
            onChange={(value) => onDraftChange({ ...draft, httpIdleTimeoutMs: value })}
            precision={0}
            placeholder="默认"
            disabled={!editable || saving}
            aria-label="出站空闲超时（毫秒）"
            style={{ width: 152 }}
          />
        </div>
      </div>

      {validationError !== null && <FieldError className="mt-2">{validationError}</FieldError>}
      {saveError !== null && <FieldError className="mt-2">{saveError}</FieldError>}

      <p className="mt-2 text-xs text-muted-foreground">
        只覆盖这三个键（其余运行参数、出站代理、可见模型请在下方「本机配置文件 → 运行参数」里改，保存后原样保留）。
        「默认」= 删掉该键、跟随 pi 自己的缺省；出站空闲超时单位毫秒、下界 {HTTP_IDLE_TIMEOUT_MIN_MS}（
        {HTTP_IDLE_TIMEOUT_MIN_MS} = 关闭空闲超时），留空同样 = 跟随 pi 缺省。保存后立即生效。
      </p>
    </SectionCard>
  );
}

export function RuntimeParamsPanel() {
  const showToast = useUiStore((s) => s.showToast);
  const [draft, setDraft] = useState<RuntimeParamsDraft>(draftFrom({} as RuntimeParams));
  const [saveError, setSaveError] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const { state, setState, reload } = useConfigFilePanelState<{ params: RuntimeParams; original: Record<string, unknown>; text: string }>(
    "settings.json",
    (res) => {
      const parsed = readRuntimeParams(res.content);
      if (!parsed.ok) return { ok: false, reason: parsed.reason };
      setDraft(draftFrom(parsed.params));
      return { ok: true, data: { params: parsed.params, original: parsed.original, text: res.content } };
    },
    () => {
      setSaveError(null);
      setValidationError(null);
    },
  );

  useRegisterDirty(runtimeParamsDirty(state, draft));

  async function handleSave(): Promise<void> {
    if (saving || state.status !== "ready") return;
    let current: string;
    try {
      current = (await getConfigFile("settings.json")).content;
    } catch (err) {
      setSaveError(messageOf(err, "读取失败，请重试"));
      return;
    }
    if (configFileChanged(state.text, current)) {
      setSaveError(CONFIG_STALE_MESSAGE);
      return;
    }
    const next = paramsFrom(draft);
    if (next.httpIdleTimeoutMs !== undefined) {
      const problem = httpIdleTimeoutProblem(next.httpIdleTimeoutMs);
      if (problem !== null) {
        setValidationError(problem);
        return;
      }
    }
    setValidationError(null);
    setSaveError(null);
    setSaving(true);
    const text = composeSettingsText(state.original, next);
    try {
      await saveConfigFile("settings.json", text);
      setState({ status: "ready", params: next, original: state.original, text });
      showToast("已保存，立即生效");
    } catch (err) {
      setSaveError(messageOf(err, "保存失败，请重试"));
    } finally {
      setSaving(false);
    }
  }

  async function requestReload(): Promise<void> {
    if (runtimeParamsDirty(state, draft)) {
      const ok = await useUiStore.getState().confirm({
        title: "重新读取会丢弃未保存的修改",
        description: "运行参数表单有未保存的修改，重新读取后这些修改会丢失。",
        danger: true,
      });
      if (!ok) return;
    }
    reload();
  }

  return (
    <RuntimeParamsForm
      state={state}
      draft={draft}
      saving={saving}
      saveError={saveError}
      validationError={validationError}
      onDraftChange={(value) => {
        setDraft(value);
        setValidationError(null);
      }}
      onSave={() => void handleSave()}
      onReload={() => void requestReload()}
    />
  );
}
