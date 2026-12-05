// 调试页「提示词」卡（契约 = docs/ui/DESIGN.md `debug-page` / docs/design/20-context.md §1.1）
//
// 内核提示词（小说 / 练习 / 剧情推演 / 行内补全）= 内置常量 + **本书**可选整份覆盖（`<工作区>/prompts.json`，随书进备份 / 导出 / 云端）。
// **份数不进文案**：文案写「全部」，份数的唯一出处是服务端下发的本书适用键集（= shared `PROMPT_KEYS_BY_KIND`）。
// 本卡只管「写」与「显示」，不做任何提示词拼装：内置原文由服务端下发（客户端拿不到 agent 包），
// 覆盖语义（归一 / 上限 / 回落 / 越界键忽略）全在服务端，这里只提交整份状态。
//
// 交互红线（契约 = DESIGN.md `prompt-override`）：
// 1. **「自定义」是显式动作**：默认只读展示当前生效的文本，点了才把文本复制进可编辑框——
//    避免「点开看看顺手保存」生成一份不再跟随版本更新的快照。
// 2. **恢复类动作只在只读态可点，且有未保存改动时禁用**：它们是立即落盘的服务端写；放进编辑态会出现
//    「已删键、草稿还在，下一次保存又写回」的自我撤销，而 `enabled` 脏时点恢复会让开关静默弹回。
// 3. **「与内置对比」是只读态里的行内展开块，不是弹窗**：弹窗最大档 672px 读不下中文长行；
//    换提示词 / 恢复成功 / 进编辑态都要收起（对比对象已不存在或已换）。
//
// 分层：`PromptOverrideCard` = 容器（请求 / 状态机 / 守卫 / 弹窗）；`PromptOverrideView` = 纯展示
// （SSR 走查用——本仓无 jsdom，展示态只能直渲染，见 `search-key-panel` 同款先例）。
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, Input, Segmented, Switch } from "antd";
import { CopyOutlined } from "@ant-design/icons";
import Markdown from "@ant-design/x-markdown";
import { PROMPT_KEY_LABELS, type PromptKey } from "@whispering233/ai-editor-shared";
import { ApiError, getProjectPrompts, saveProjectPrompts, type ProjectPromptsPayload } from "../../lib/api";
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

/** 只读态的两档视图（默认排版；切换只影响展示，不落盘） */
export type PromptView = "rendered" | "raw";

export interface PromptOverrideViewProps {
  data: ProjectPromptsPayload;
  enabled: boolean;
  active: PromptKey;
  /** 当前项的草稿（缺省 = 只读态） */
  draft: KeyDraft | undefined;
  dirty: boolean;
  saving: boolean;
  saveError: string | null;
  /** 只读态：该项已有覆盖（决定「编辑 / 与内置对比」是否出现） */
  overridden: boolean;
  /** 有覆盖的份数（≥1 才渲染「全部恢复内置」） */
  overrideCount: number;
  /** 两个恢复按钮共用：有未保存改动（草稿 / `enabled` 脏）时禁用——它们都是立即落盘的服务端写 */
  restoreDisabled: boolean;
  /** 本机旧配置里还有本书适用的文本（渲染「导入本机旧配置」入口） */
  legacyAvailable: boolean;
  /** 只读态的视图（`排版` / `原文`） */
  view: PromptView;
  /** 对比块是否展开 */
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
  /** 「当前」= 落盘后真正会用的文本（草稿只在编辑态正文里，不算当前） */
  const current = data.prompts[active] ?? builtin;
  const shown = editing ? (draft?.text ?? "") : current;
  /** 恢复按钮的禁用理由（未覆盖 / 有未保存改动），写进 `title`——不只靠禁用态自己解释 */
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
          {/* 复制与视图切换同处右端：两个视图共用同一个复制入口（复制的是底层文本） */}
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
          // 等宽挂外层：antd 根元素上的 `font-*` / `text-*` 会被它后注入的无层 CSS 压掉（design-discipline 守卫）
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
          /* 排版视图：与 `StyleNotes` 同一条分工——只读看排版、编辑看源码 */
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

/** 容器：请求 / 状态机 / 离开守卫 / 两个弹窗 */
export function PromptOverrideCard() {
  const showToast = useUiStore((s) => s.showToast);
  const projectId = useProjectStore((s) => s.config?.id ?? null);
  const [data, setData] = useState<ProjectPromptsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  /** 未打开项目（409 NO_PROJECT_OPEN）= 空态，不是错误（提示词属于书） */
  const [noProject, setNoProject] = useState(false);
  const [enabled, setEnabled] = useState(true);
  const [drafts, setDrafts] = useState<Partial<Record<PromptKey, KeyDraft>>>({});
  const [active, setActive] = useState<PromptKey>("novel");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  /** 只读态视图（展示偏好，不落盘）：换键 / 重新读取都不重置 */
  const [view, setView] = useState<PromptView>("rendered");
  /** 对比块（默认收起；换键 / 进编辑态 / 恢复成功都收起） */
  const [diffOpen, setDiffOpen] = useState(false);
  const [confirmingReset, setConfirmingReset] = useState(false);
  const [confirmingResetAll, setConfirmingResetAll] = useState(false);
  /** 本次请求发起的项目 id（换书判定 + 丢弃草稿提示用） */
  const projectIdRef = useRef<string | null>(null);
  projectIdRef.current = projectId;
  /** 上次 load 命中的项目（`undefined` = 尚未跑完第一次，`null` = 当时无项目）：换书才重拉，首帧不重复拉 */
  const loadedForRef = useRef<string | null | undefined>(undefined);
  /** 换书 effect 读最新脏值（不把 dirty 写进依赖，免得每次输入都重订一次） */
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
      setDrafts({}); // 重新读取 = 丢弃草稿（用户显式动作 / 换书）
    } catch (err) {
      // 无项目 = 空态（不是错误样式）：没书就没有可编辑对象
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

  /** 任一键在编辑态且文本与落盘值不同 = 脏；`enabled` 开关也算 */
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

  /**
   * 换书：旧草稿属于上一本书，不能带过去。**页面离开守卫是第一道闸**（真正的丢稿确认在导航时），
   * 这里只做防御性重拉 + 一句可见提示，不弹「取消后仍把草稿留在新书上」的假选择。
   */
  useEffect(() => {
    if (loadedForRef.current === undefined) return; // 首次 load 还在途：挂载 effect 已经发过了
    if (projectId === loadedForRef.current) return;
    if (loadedForRef.current !== null && dirtyRef.current) {
      showToast("已切换书籍，未保存的提示词修改已丢弃", "info", "prompts-switch");
    }
    void load();
  }, [projectId, load, showToast]);

  /** 换书后适用键集可能变了（小说三份 / 练习一份）：选中项落到新书的第一份 */
  useEffect(() => {
    if (data === null) return;
    if (!data.keys.includes(active)) setActive(data.keys[0] ?? "novel");
  }, [data, active]);

  /** 本书适用的键（服务端下发，= shared `PROMPT_KEYS_BY_KIND`）——所有循环都只走它 */
  const keys = data?.keys ?? [];
  /** 本机旧配置（已退役）里还有本书适用的文本 → 渲染一次性导入入口 */
  const legacy = data?.legacy?.prompts;
  const legacyAvailable = legacy !== undefined && Object.keys(legacy).length > 0;
  const anyEditing = keys.some((key) => drafts[key]?.editing === true);
  /** 有覆盖的份数（≥1 才渲染「全部恢复内置」） */
  const overrideCount = keys.filter((key) => data?.prompts[key] !== undefined).length;
  /**
   * 两个恢复按钮共用一条禁用判据：它们是**立即落盘**的服务端写，不能跟未保存状态互相踩。
   * - 任一键在编辑态（就算文本没改）：避免「服务端已删、草稿还在，下一次保存又写回」；
   * - `enabled` 开关脏时也不能点：`handleReset` 提交的是**已落盘**的 `enabled`，
   *   否则用户拨了开关再点恢复，开关会默默弹回而 toast 只说「已恢复」。
   */
  const restoreDisabled = anyEditing || (data !== null && enabled !== data.enabled);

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

  /** 恢复默认 = 删除该键（立即落盘；只在只读态出现——见文件头第 2 条） */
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
    setDiffOpen(false); // 覆盖已删：对比对象不存在了
    showToast("已恢复内置提示词", "success", "prompts");
  }

  /** 全部恢复 = 清空所有覆盖（`prompts: {}` 合法；`enabled` 保留落盘值，不跟着重置） */
  async function handleResetAll(): Promise<void> {
    if (data === null) return;
    const res = await saveProjectPrompts({ enabled: data.enabled, prompts: {} });
    setData(res);
    setEnabled(res.enabled);
    setDrafts({});
    setDiffOpen(false);
    showToast("已全部恢复内置", "success", "prompts");
  }

  /**
   * 导入本机旧配置：**只填编辑草稿、不落盘**（保存仍是一次显式动作），只搬文本不搬旧 `enabled`。
   * 当前项没有旧文本时跳到第一份有旧文本的键，免得「点了没反应」。
   */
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

  /** 复制：两个面（当前提示词 / 内置原文）共用同一个 toast key，连点不会叠条。
   * **必须在早退分支之前定义**：早退分支里也要跑同一批 hooks，否则首帧（数据未到）
   * 会比后续帧少跑一个 hook，React 直接抛「Rendered fewer hooks than expected」把整页炸成兜底页
   * （2026-12 已实测发生过：SSR 走查只渲染视图层，看不见容器里的 hooks 顺序问题）。 */
  const copyText = useCallback(
    (text: string): void => {
      void navigator.clipboard
        .writeText(text)
        .then(() => showToast("已复制", "success", "prompts-copy"))
        .catch(() => showToast("复制失败，请手动选择文本", "error", "prompts-copy"));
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
          setDiffOpen(false); // 换提示词 = 对比对象换了，收起来（不把上一份的差异留在屏幕上）
          setSaveError(null);
        }}
        onViewChange={setView}
        onToggleDiff={() => setDiffOpen((open) => !open)}
        onStartEditing={() => {
          setDiffOpen(false); // 进编辑态 = 看草稿，不是看差异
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
        onCopyCurrent={copyText}
        onCopyBuiltin={copyText}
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
