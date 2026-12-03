// 调试页「提示词」卡（契约 = docs/ui/DESIGN.md `debug-page` / docs/design/20-context.md §1.1）
//
// 三份内核提示词（小说 / 练习 / 剧情推演）= 内置常量 + 可选整份覆盖（`~/.ai-editor/prompts.json`）。
// 本卡只管「写」与「显示来源」，不做任何提示词拼装：内置原文由服务端下发（客户端拿不到 agent 包），
// 覆盖语义（归一 / 上限 / 回落）全在服务端，这里只提交整份状态。
//
// 两条交互红线：
// 1. **「自定义」是显式动作**：默认只读展示内置原文，点了才把文本复制进可编辑框——
//    避免「点开看看顺手保存」生成一份不再跟随版本更新的快照。
// 2. **「恢复默认」只在只读态出现**：它是立即落盘的服务端写；放进编辑态会出现
//    「已删键、草稿还在，下一次保存又写回」的自我撤销。
//
// 分层：`PromptOverrideCard` = 容器（请求 / 状态机 / 守卫 / 弹窗）；`PromptOverrideView` = 纯展示
// （SSR 走查用——本仓无 jsdom，展示态只能直渲染，见 `search-key-panel` 同款先例）。
import { useCallback, useEffect, useMemo, useState } from "react";
import { Button, Input, Segmented, Switch } from "antd";
import { PROMPT_KEY_LABELS, PROMPT_KEYS, type PromptKey } from "@whispering233/ai-editor-shared";
import { ApiError, getPrompts, savePrompts, type SettingsPromptsPayload } from "../../lib/api";
import { useUnsavedGuard } from "../../hooks/use-unsaved-guard";
import { useUiStore } from "../../stores/ui";
import { SectionCard } from "../ui/section-card";
import { ErrorBanner } from "../ui/error-banner";
import { FieldError } from "../ui/field-error";
import { SkeletonBlock } from "../ui/skeleton-block";
import { TypeChip } from "../ui/tag-chip";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "../ui/dialog";
import { ConfirmDialog } from "../outline/dialogs";

/** 某项的编辑草稿（`editing = false` 时 text 不参与判定） */
export interface KeyDraft {
  editing: boolean;
  text: string;
}

/** 错误文案（服务端文案优先，网络错误给可读兜底） */
function messageOf(err: unknown, fallback: string): string {
  return err instanceof ApiError ? err.message : fallback;
}

/** 来源徽标文案：有覆盖时区分「自定义 / 已停用」，没有覆盖一律「内置」 */
export function sourceLabel(override: string | undefined, enabled: boolean): string {
  if (override === undefined) return "内置";
  return enabled ? "自定义" : "已停用";
}

export interface PromptOverrideViewProps {
  data: SettingsPromptsPayload;
  enabled: boolean;
  active: PromptKey;
  /** 当前项的草稿（缺省 = 只读态） */
  draft: KeyDraft | undefined;
  dirty: boolean;
  saving: boolean;
  saveError: string | null;
  /** 只读态：该项已有覆盖（决定「编辑 / 恢复默认 / 查看内置原文」是否出现） */
  overridden: boolean;
  anyEditing: boolean;
  onEnabledChange: (next: boolean) => void;
  onActiveChange: (next: PromptKey) => void;
  onStartEditing: () => void;
  onCancelEditing: () => void;
  onTextChange: (text: string) => void;
  onSave: () => void;
  onResetRequest: () => void;
  onPreviewRequest: () => void;
}

/** 纯展示层（SSR 走查入口；不含请求与弹窗） */
export function PromptOverrideView({
  data,
  enabled,
  active,
  draft,
  dirty,
  saving,
  saveError,
  overridden,
  anyEditing,
  onEnabledChange,
  onActiveChange,
  onStartEditing,
  onCancelEditing,
  onTextChange,
  onSave,
  onResetRequest,
  onPreviewRequest,
}: PromptOverrideViewProps) {
  const builtin = data.builtin[active];
  const editing = draft?.editing === true;
  const shown = editing ? (draft?.text ?? "") : (data.prompts[active] ?? builtin);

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
        <div className="flex items-center gap-2">
          <Switch size="small" checked={enabled} onChange={onEnabledChange} aria-label="启用自定义提示词" />
          <span className="text-sm">启用自定义提示词</span>
          <span className="text-xs text-muted-foreground">
            关闭后三份都使用内置文本（自定义内容保留，可随时再打开）
          </span>
        </div>

        {data.fileStatus === "invalid" && (
          <ErrorBanner message={`覆盖文件已整份忽略，当前全部使用内置：${data.error ?? "结构不符"}`} />
        )}

        <Segmented
          value={active}
          onChange={(value) => onActiveChange(value as PromptKey)}
          options={PROMPT_KEYS.map((key) => ({ value: key, label: PROMPT_KEY_LABELS[key] }))}
        />

        <div className="flex items-center gap-2">
          <TypeChip>{sourceLabel(data.prompts[active], enabled)}</TypeChip>
          <span className="text-xs text-muted-foreground tabular-nums">内置 {builtin.length} 字</span>
          {dirty && <span className="text-xs text-muted-foreground">· 未保存</span>}
        </div>

        {/* 等宽挂外层：antd 根元素上的 `font-*` / `text-*` 会被它后注入的无层 CSS 压掉（design-discipline 守卫） */}
        <div className="font-mono text-xs">
          <Input.TextArea
            value={shown}
            readOnly={!editing}
            onChange={(e) => onTextChange(e.target.value)}
            maxLength={data.maxChars}
            showCount={editing}
            autoSize={{ minRows: 10, maxRows: 20 }}
            aria-label={`${PROMPT_KEY_LABELS[active]}提示词`}
          />
        </div>
        {saveError !== null && <FieldError>{saveError}</FieldError>}

        <div className="flex flex-wrap items-center gap-2">
          {!editing && !overridden && <Button onClick={onStartEditing}>自定义</Button>}
          {!editing && overridden && (
            <>
              <Button onClick={onStartEditing}>编辑</Button>
              <Button danger disabled={anyEditing} onClick={onResetRequest}>
                恢复默认
              </Button>
              <Button onClick={onPreviewRequest}>查看内置原文</Button>
            </>
          )}
          {editing && (
            <>
              <Button onClick={onCancelEditing}>取消</Button>
              <span className="text-xs text-muted-foreground">保存后下一轮对话生效</span>
            </>
          )}
        </div>
      </div>
    </SectionCard>
  );
}

/** 容器：请求 / 状态机 / 离开守卫 / 两个弹窗 */
export function PromptOverrideCard() {
  const showToast = useUiStore((s) => s.showToast);
  const [data, setData] = useState<SettingsPromptsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [enabled, setEnabled] = useState(true);
  const [drafts, setDrafts] = useState<Partial<Record<PromptKey, KeyDraft>>>({});
  const [active, setActive] = useState<PromptKey>("novel");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [confirmingReset, setConfirmingReset] = useState(false);

  const load = useCallback(async (): Promise<void> => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await getPrompts();
      setData(res);
      setEnabled(res.enabled);
      setDrafts({}); // 重新读取 = 丢弃草稿（用户显式动作）
    } catch (err) {
      setLoadError(messageOf(err, "读取提示词配置失败，请重试"));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  /** 任一键在编辑态且文本与落盘值不同 = 脏；`enabled` 开关也算 */
  const dirty = useMemo(() => {
    if (data === null) return false;
    if (enabled !== data.enabled) return true;
    return PROMPT_KEYS.some((key) => {
      const draft = drafts[key];
      if (draft === undefined || !draft.editing) return false;
      return draft.text !== (data.prompts[key] ?? data.builtin[key]);
    });
  }, [data, enabled, drafts]);

  const anyEditing = PROMPT_KEYS.some((key) => drafts[key]?.editing === true);

  /** 离开守卫：本卡是叶子草稿源（注册模块槽；页内没有切换动作，不需要 confirmLeave） */
  const confirmDiscard = useCallback(async (): Promise<boolean> => {
    if (!dirty) return true;
    return useUiStore.getState().confirm({
      title: "放弃未保存的提示词修改？",
      description: "改动尚未保存，离开后将丢失",
    });
  }, [dirty]);
  useUnsavedGuard(dirty, confirmDiscard);

  /** 保存 = 整份写入：编辑态发草稿、未编辑的键保留既有覆盖（没有键 = 恢复默认） */
  async function handleSave(): Promise<void> {
    if (data === null || saving || !dirty) return;
    setSaving(true);
    setSaveError(null);
    try {
      const prompts: Partial<Record<PromptKey, string>> = {};
      for (const key of PROMPT_KEYS) {
        const draft = drafts[key];
        if (draft?.editing === true) prompts[key] = draft.text;
        else if (data.prompts[key] !== undefined) prompts[key] = data.prompts[key];
      }
      const res = await savePrompts({ enabled, prompts });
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

  /** 恢复默认 = 删除该键（立即落盘；只在只读态出现——见文件头第 2 条） */
  async function handleReset(): Promise<void> {
    if (data === null) return;
    const prompts: Partial<Record<PromptKey, string>> = {};
    for (const key of PROMPT_KEYS) {
      const value = key === active ? undefined : data.prompts[key];
      if (value !== undefined) prompts[key] = value;
    }
    const res = await savePrompts({ enabled: data.enabled, prompts });
    setData(res);
    setEnabled(res.enabled);
    setDrafts({});
    showToast("已恢复内置提示词", "success", "prompts");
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
        anyEditing={anyEditing}
        onEnabledChange={setEnabled}
        onActiveChange={(key) => {
          setActive(key);
          setSaveError(null);
        }}
        onStartEditing={() => {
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
        onPreviewRequest={() => setPreviewing(true)}
      />

      <Dialog open={previewing} onOpenChange={setPreviewing}>
        <DialogContent width="2xl">
          <DialogHeader>
            <DialogTitle>{PROMPT_KEY_LABELS[active]} · 内置原文</DialogTitle>
          </DialogHeader>
          <div className="font-mono text-xs">
            <Input.TextArea value={data.builtin[active]} readOnly autoSize={{ minRows: 12, maxRows: 22 }} />
          </div>
          <DialogFooter>
            <Button onClick={() => setPreviewing(false)}>关闭</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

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
    </>
  );
}
