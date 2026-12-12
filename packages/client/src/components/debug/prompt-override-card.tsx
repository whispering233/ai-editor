import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, Input, Segmented, Switch } from "antd";
import { CopyOutlined } from "@ant-design/icons";
import Markdown from "@ant-design/x-markdown";
import { PROMPT_KEY_LABELS, type PromptKey } from "@whispering233/ai-editor-shared";
import { ApiError, getProjectPrompts, saveProjectPrompts, type ProjectPromptsPayload } from "../../lib/api";
import { copyText } from "../../lib/clipboard";
import { useUnsavedGuard } from "../../hooks/use-unsaved-guard";
import { useUiStore } from "../../stores/ui";
import { useProjectStore } from "../../stores/project";
import { SectionCard } from "../ui/section-card";
import { EmptyState } from "../ui/empty-state";
import { ErrorBanner } from "../ui/error-banner";
import { FieldError } from "../ui/field-error";
import { SkeletonBlock } from "../ui/skeleton-block";
import { TextBlock } from "../ui/text-block";
import { TypeChip } from "../ui/tag-chip";
import { PromptDiff } from "./prompt-diff";
import { ConfirmDialog } from "../outline/dialogs";

export interface KeyDraft {
  editing: boolean;
  text: string;
}

function messageOf(err: unknown, fallback: string): string {
  return err instanceof ApiError ? err.message : fallback;
}

export function sourceLabel(override: string | undefined, enabled: boolean): string {
  if (override === undefined) return "内置";
  return enabled ? "自定义" : "已停用";
}

export type PromptView = "rendered" | "raw";

export interface PromptOverrideViewProps {
  data: ProjectPromptsPayload;
  enabled: boolean;
  active: PromptKey;
  draft: KeyDraft | undefined;
  dirty: boolean;
  saving: boolean;
  saveError: string | null;
  overridden: boolean;
  overrideCount: number;
  restoreDisabled: boolean;
  legacyAvailable: boolean;
  view: PromptView;
  diffOpen: boolean;
  onEnabledChange: (next: boolean) => void;
  onActiveChange: (next: PromptKey) => void;
  onViewChange: (next: PromptView) => void;
  onToggleDiff: () => void;
  onStartEditing: () => void;
  onCancelEditing: () => void;
  onTextChange: (text: string) => void;
  onSave: () => void;
  onResetRequest: () => void;
  onResetAllRequest: () => void;
  onImportLegacy: () => void;
  onCopyCurrent: (text: string) => void;
  onCopyBuiltin: (text: string) => void;
}

export function PromptOverrideView({
  data,
  enabled,
  active,
  draft,
  dirty,
  saving,
  saveError,
  overridden,
  overrideCount,
  restoreDisabled,
  legacyAvailable,
  view,
  diffOpen,
  onEnabledChange,
  onActiveChange,
  onViewChange,
  onToggleDiff,
  onStartEditing,
  onCancelEditing,
  onTextChange,
  onSave,
  onResetRequest,
  onResetAllRequest,
  onImportLegacy,
  onCopyCurrent,
  onCopyBuiltin,
}: PromptOverrideViewProps) {
  const builtin = data.builtin[active];
  const editing = draft?.editing === true;
  const current = data.prompts[active] ?? builtin;
  const shown = editing ? (draft?.text ?? "") : current;
  const restoreTitle = !overridden ? "当前就在用内置" : restoreDisabled ? "有未保存的修改，先保存或取消" : undefined;

  return (
    <SectionCard
      title="提示词"
      action={
        <Button type="primary" size="small" loading={saving} disabled={!dirty} onClick={onSave}>
          保存
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        <div
          className="flex items-center gap-2"
          title={overrideCount === 0 ? "还没有自定义内容，启停没有意义" : undefined}
        >
          <Switch
            size="small"
            checked={enabled}
            disabled={overrideCount === 0}
            onChange={onEnabledChange}
            aria-label="启用本书自定义提示词"
          />
          <span className="text-sm">启用本书自定义提示词</span>
          <span className="text-xs text-muted-foreground">
            关闭后全部使用内置文本（自定义内容保留，可随时再打开）
          </span>
        </div>

        {data.fileStatus === "invalid" && (
          <ErrorBanner message={`本书提示词覆盖文件已整份忽略，当前全部使用内置：${data.error ?? "结构不符"}`} />
        )}

        <Segmented
          value={active}
          onChange={(value) => onActiveChange(value as PromptKey)}
          options={data.keys.map((key) => ({ value: key, label: PROMPT_KEY_LABELS[key] }))}
        />

        <div className="flex items-center gap-2">
          <TypeChip>{sourceLabel(data.prompts[active], enabled)}</TypeChip>
          <span className="text-xs text-muted-foreground tabular-nums">
            内置 {builtin.length} 字 · 当前 {current.length} 字
          </span>
          {dirty && <span className="text-xs text-muted-foreground">· 未保存</span>}
          {legacyAvailable && (
            <Button
              size="small"
              type="link"
              title="把本机旧配置里本书适用的提示词填进编辑草稿（保存后才生效）"
              onClick={onImportLegacy}
            >
              导入本机旧配置
            </Button>
          )}
          {!editing && (
            <div className="ml-auto flex items-center gap-2">
              <Segmented
                size="small"
                value={view}
                onChange={(value) => onViewChange(value as PromptView)}
                options={[
                  { value: "rendered", label: "排版" },
                  { value: "raw", label: "原文" },
                ]}
              />
              <Button
                size="small"
                type="text"
                icon={<CopyOutlined />}
                aria-label={`复制${PROMPT_KEY_LABELS[active]}提示词`}
                title="复制提示词"
                onClick={() => onCopyCurrent(current)}
              />
            </div>
          )}
        </div>

        {editing ? (
          <div className="font-mono text-xs">
            <Input.TextArea
              value={shown}
              onChange={(e) => onTextChange(e.target.value)}
              maxLength={data.maxChars}
              showCount
              autoSize={{ minRows: 10, maxRows: 20 }}
              aria-label={`${PROMPT_KEY_LABELS[active]}提示词`}
            />
          </div>
        ) : view === "rendered" ? (
          <div className="rounded-md border border-border p-3 text-sm">
            <Markdown>{current}</Markdown>
          </div>
        ) : (
          <TextBlock text={current} label={`${PROMPT_KEY_LABELS[active]}提示词`} />
        )}
        {saveError !== null && <FieldError>{saveError}</FieldError>}

        <div className="flex flex-wrap items-center gap-2">
          {!editing && (
            <>
              {overridden ? <Button onClick={onStartEditing}>编辑</Button> : <Button onClick={onStartEditing}>自定义</Button>}
              <Button danger disabled={!overridden || restoreDisabled} title={restoreTitle} onClick={onResetRequest}>
                恢复默认
              </Button>
              {overridden && <Button onClick={onToggleDiff}>{diffOpen ? "收起对比" : "与内置对比"}</Button>}
              {overrideCount > 0 && (
                <Button className="ml-auto" disabled={restoreDisabled} title={restoreTitle} onClick={onResetAllRequest}>
                  全部恢复内置
                </Button>
              )}
            </>
          )}
          {editing && (
            <>
              <Button onClick={onCancelEditing}>取消</Button>
              <span className="text-xs text-muted-foreground">保存后下一轮对话生效</span>
            </>
          )}
        </div>

        {!editing && overridden && diffOpen && (
          <PromptDiff builtin={builtin} custom={current} onCopyBuiltin={() => onCopyBuiltin(builtin)} />
        )}
      </div>
    </SectionCard>
  );
}

export function PromptOverrideCard() {
  const showToast = useUiStore((s) => s.showToast);
  const projectId = useProjectStore((s) => s.config?.id ?? null);
  const [data, setData] = useState<ProjectPromptsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [noProject, setNoProject] = useState(false);
  const [enabled, setEnabled] = useState(true);
  const [drafts, setDrafts] = useState<Partial<Record<PromptKey, KeyDraft>>>({});
  const [active, setActive] = useState<PromptKey>("novel");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [view, setView] = useState<PromptView>("rendered");
  const [diffOpen, setDiffOpen] = useState(false);
  const [confirmingReset, setConfirmingReset] = useState(false);
  const [confirmingResetAll, setConfirmingResetAll] = useState(false);
  const projectIdRef = useRef<string | null>(null);
  projectIdRef.current = projectId;
  const loadedForRef = useRef<string | null | undefined>(undefined);
  const dirtyRef = useRef(false);

  const load = useCallback(async (): Promise<void> => {
    const requestProject = projectIdRef.current;
    setLoading(true);
    setLoadError(null);
    setNoProject(false);
    try {
      const res = await getProjectPrompts();
      loadedForRef.current = requestProject;
      setData(res);
      setEnabled(res.enabled);
      setDrafts({});
    } catch (err) {
      if (err instanceof ApiError && (err.code as string) === "NO_PROJECT_OPEN") {
        loadedForRef.current = requestProject;
        setNoProject(true);
        setData(null);
        return;
      }
      setLoadError(messageOf(err, "读取提示词配置失败，请重试"));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const dirty = useMemo(() => {
    if (data === null) return false;
    if (enabled !== data.enabled) return true;
    return data.keys.some((key) => {
      const draft = drafts[key];
      if (draft === undefined || !draft.editing) return false;
      return draft.text !== (data.prompts[key] ?? data.builtin[key]);
    });
  }, [data, enabled, drafts]);
  dirtyRef.current = dirty;

  useEffect(() => {
    if (loadedForRef.current === undefined) return;
    if (projectId === loadedForRef.current) return;
    if (loadedForRef.current !== null && dirtyRef.current) {
      showToast("已切换书籍，未保存的提示词修改已丢弃", "info", "prompts-switch");
    }
    void load();
  }, [projectId, load, showToast]);

  useEffect(() => {
    if (data === null) return;
    if (!data.keys.includes(active)) setActive(data.keys[0] ?? "novel");
  }, [data, active]);

  const keys = data?.keys ?? [];
  const legacy = data?.legacy?.prompts;
  const legacyAvailable = legacy !== undefined && Object.keys(legacy).length > 0;
  const anyEditing = keys.some((key) => drafts[key]?.editing === true);
  const overrideCount = keys.filter((key) => data?.prompts[key] !== undefined).length;
  const restoreDisabled = anyEditing || (data !== null && enabled !== data.enabled);

  const confirmDiscard = useCallback(async (): Promise<boolean> => {
    if (!dirty) return true;
    return useUiStore.getState().confirm({
      title: "放弃未保存的提示词修改？",
      description: "改动尚未保存，离开后将丢失",
    });
  }, [dirty]);
  useUnsavedGuard(dirty, confirmDiscard);

  async function handleSave(): Promise<void> {
    if (data === null || saving || !dirty) return;
    setSaving(true);
    setSaveError(null);
    try {
      const prompts: Partial<Record<PromptKey, string>> = {};
      for (const key of data.keys) {
        const draft = drafts[key];
        if (draft?.editing === true) prompts[key] = draft.text;
        else if (data.prompts[key] !== undefined) prompts[key] = data.prompts[key];
      }
      const res = await saveProjectPrompts({ enabled, prompts });
      setData(res);
      setEnabled(res.enabled);
      setDrafts({});
      showToast("已保存，下一轮对话生效", "success", "prompts");
    } catch (err) {
      setSaveError(messageOf(err, "保存失败，请重试"));
    } finally {
      setSaving(false);
    }
  }

  async function handleReset(): Promise<void> {
    if (data === null) return;
    const prompts: Partial<Record<PromptKey, string>> = {};
    for (const key of data.keys) {
      const value = key === active ? undefined : data.prompts[key];
      if (value !== undefined) prompts[key] = value;
    }
    const res = await saveProjectPrompts({ enabled: data.enabled, prompts });
    setData(res);
    setEnabled(res.enabled);
    setDrafts({});
    setDiffOpen(false);
    showToast("已恢复内置提示词", "success", "prompts");
  }

  async function handleResetAll(): Promise<void> {
    if (data === null) return;
    const res = await saveProjectPrompts({ enabled: data.enabled, prompts: {} });
    setData(res);
    setEnabled(res.enabled);
    setDrafts({});
    setDiffOpen(false);
    showToast("已全部恢复内置", "success", "prompts");
  }

  function handleImportLegacy(): void {
    if (data === null || !legacyAvailable) return;
    const source = data.legacy?.prompts ?? {};
    setDrafts((prev) => {
      const next = { ...prev };
      for (const key of data.keys) {
        const text = source[key];
        if (text !== undefined) next[key] = { editing: true, text };
      }
      return next;
    });
    const firstWithText = data.keys.find((key) => source[key] !== undefined);
    if (source[active] === undefined && firstWithText !== undefined) setActive(firstWithText);
    setDiffOpen(false);
    setSaveError(null);
    showToast("已填入草稿", "info", "prompts-import");
  }

  const onCopy = useCallback(
    (text: string): void => {
      void copyText(text).then((ok) => {
        showToast(ok ? "已复制" : "复制失败，请手动选择文本", ok ? "success" : "error", "prompts-copy");
      });
    },
    [showToast],
  );

  if (noProject) {
    return (
      <SectionCard title="提示词">
        <EmptyState padding="sm">先打开一本书，再编辑本书提示词。</EmptyState>
      </SectionCard>
    );
  }

  if (data === null) {
    return (
      <SectionCard title="提示词">
        {loading ? (
          <SkeletonBlock rows={4} />
        ) : (
          <ErrorBanner message={loadError ?? "读取失败"} onRetry={() => void load()} />
        )}
      </SectionCard>
    );
  }

  return (
    <>
      <PromptOverrideView
        data={data}
        enabled={enabled}
        active={active}
        draft={drafts[active]}
        dirty={dirty}
        saving={saving}
        saveError={saveError}
        overridden={data.prompts[active] !== undefined}
        overrideCount={overrideCount}
        restoreDisabled={restoreDisabled}
        legacyAvailable={legacyAvailable}
        view={view}
        diffOpen={diffOpen}
        onEnabledChange={setEnabled}
        onActiveChange={(key) => {
          setActive(key);
          setDiffOpen(false);
          setSaveError(null);
        }}
        onViewChange={setView}
        onToggleDiff={() => setDiffOpen((open) => !open)}
        onStartEditing={() => {
          setDiffOpen(false);
          setDrafts((prev) => ({ ...prev, [active]: { editing: true, text: data.prompts[active] ?? data.builtin[active] } }));
          setSaveError(null);
        }}
        onCancelEditing={() => {
          setDrafts((prev) => {
            const next = { ...prev };
            delete next[active];
            return next;
          });
          setSaveError(null);
        }}
        onTextChange={(text) => setDrafts((prev) => ({ ...prev, [active]: { editing: true, text } }))}
        onSave={() => void handleSave()}
        onResetRequest={() => setConfirmingReset(true)}
        onResetAllRequest={() => setConfirmingResetAll(true)}
        onImportLegacy={handleImportLegacy}
        onCopyCurrent={onCopy}
        onCopyBuiltin={onCopy}
      />

      {confirmingReset && (
        <ConfirmDialog
          title="恢复内置提示词？"
          description={`将删除「${PROMPT_KEY_LABELS[active]}」的自定义内容，之后跟随版本更新的内置文本。此操作不可撤销。`}
          confirmLabel="恢复默认"
          danger
          onConfirm={handleReset}
          onClose={() => setConfirmingReset(false)}
        />
      )}

      {confirmingResetAll && (
        <ConfirmDialog
          title="全部恢复内置提示词？"
          description={`将删除本书全部自定义内容：${keys
            .filter((key) => data.prompts[key] !== undefined)
            .map((key) => PROMPT_KEY_LABELS[key])
            .join("、")}。之后全部跟随版本更新的内置文本，此操作不可撤销。`}
          confirmLabel="全部恢复"
          danger
          onConfirm={handleResetAll}
          onClose={() => setConfirmingResetAll(false)}
        />
      )}
    </>
  );
}
