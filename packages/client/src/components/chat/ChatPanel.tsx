import { useEffect, useMemo, useRef, useState } from "react";
import type { ComponentRef, ComponentType, ReactNode } from "react";
import { Bubble, Conversations, Sender, ThoughtChain } from "@ant-design/x";
import type { ConversationItemType, ThoughtChainItemType } from "@ant-design/x";
import { Alert, Button, Dropdown as AntDropdown, Popover, Select, Switch, Tag, theme } from "antd";
import type { ButtonProps, MenuProps } from "antd";
import {
  BulbOutlined,
  CloseOutlined,
  CopyOutlined,
  DownOutlined,
  EditOutlined,
  ForkOutlined,
  MessageOutlined,
  PlusOutlined,
  ReloadOutlined,
  RightOutlined,
  ToolOutlined,
} from "@ant-design/icons";
import Markdown from "@ant-design/x-markdown";
import { useMediaQuery } from "../../hooks/use-media-query";
import { useYoloPreference } from "../../hooks/use-yolo";
import { copyText } from "../../lib/clipboard";
import { CHAT_MIN_WIDTH } from "../../hooks/use-panels";
import { useProjectStore } from "../../stores/project";
import { useUiStore } from "../../stores/ui";
import { rollbackLlmConfig } from "../../lib/llm-config";
import {
  ApiError,
  getSessionThinking,
  getSettingsLlm,
  resolveNames,
  updateSettingsLlm,
  type ResolvedNames,
  type SettingsLlmConfig,
  type ThinkingLevel,
} from "../../lib/api";
import {
  collectIdCandidates,
  summarizePreview,
  summarizeToolCall,
} from "../../lib/tool-call-summary";
import {
  isProposalActionable,
  useChatStore,
  type ChatMessageView,
  type FocusContext,
  type ProposalCard,
  type StreamToolRecord,
} from "../../stores/chat";
import { SessionStatusBar } from "./session-status-bar";
import { parseSourceCards, SourceCardList } from "./source-cards";
import type { ChatBranchPoint, ChatSessionSummary } from "@whispering233/ai-editor-shared";

import {
  buildDeductionMarks,
  formatRelativeTime,
  PROPOSAL_TOOLS,
} from "@whispering233/ai-editor-shared";
import { cn } from "../../lib/utils";
import { skeletonClass } from "../../lib/styles";
import { ConfirmDialog } from "../outline/dialogs";
import { FieldError } from "@/components/ui/field-error";
import { ErrorBanner } from "@/components/ui/error-banner";

export const PROPOSAL_TYPE_LABELS: Record<string, string> = {
  propose_create_entity: "新建实体",
  propose_update_entity: "更新实体",
  propose_delete_entity: "删除实体",
  propose_add_relation: "新增关系",
  propose_remove_relation: "移除关系",
  propose_add_delta: "追加变更",
  propose_outline_node: "新建大纲节点",
  propose_move_node: "移动大纲节点",
  propose_delete_node: "删除大纲节点",
  propose_update_outline_node: "更新大纲节点",
  propose_create_hook: "新建伏笔",
  propose_update_hook: "更新伏笔",
  propose_advance_hook: "推进伏笔",
  propose_resolve_hook: "回收伏笔",
  propose_abandon_hook: "废弃伏笔",
  propose_reorder_timepoints: "重排时间轴时间点",
  propose_create_reference: "新建参考资料",
};

const FOCUS_TYPE_LABELS: Record<string, string> = {
  character: "角色",
  setting: "设定",
  location: "地点",
  hook: "伏笔",
  event: "事件",
  timepoint: "时间点",
  reference: "参考资料",
};

export function focusLabel(ctx: FocusContext, name?: string | null, deductionCount?: number): string {
  if (ctx.deduction_prep === true) return "开篇筹备";
  if (ctx.focus_deduction === true) {
    return deductionCount === undefined ? "推演边界" : `推演边界 · ${deductionCount} 个`;
  }
  const raw = ctx.focus_entity_id ?? ctx.focus_node_id ?? "";
  const typeLabel = ctx.focus_entity_type
    ? (FOCUS_TYPE_LABELS[ctx.focus_entity_type] ?? ctx.focus_entity_type)
    : ctx.focus_node_id
      ? "大纲节点"
      : "";
  const display = name === undefined ? "" : (name ?? raw);
  if (typeLabel && display) return `${typeLabel} ${display}`;
  return typeLabel || display || "当前内容";
}

interface ToolCallShape {
  id?: string;
  tool?: string;
  name?: string;
  args?: unknown;
}
export const asToolCall = (c: unknown): ToolCallShape => {
  if (typeof c !== "object" || c === null) return {};
  const wire = c as {
    id?: string;
    type?: string;
    name?: string;
    arguments?: unknown;
    function?: { name?: string; arguments?: unknown };
  };
  if (wire.function !== undefined || typeof wire.name === "string") {
    const raw = wire.function === undefined ? wire.arguments : wire.function.arguments;
    let args: unknown = raw;
    if (typeof raw === "string") {
      try {
        args = JSON.parse(raw);
      } catch {
      }
    }
    const name = wire.function === undefined ? wire.name : wire.function.name;
    return { id: wire.id, tool: name, name, args };
  }
  return wire as ToolCallShape;
};

const THINKING_LEVEL_OPTIONS: ThinkingLevel[] = [
  "off",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
];

function ComposerConfigRow() {
  const [settings, setSettings] = useState<SettingsLlmConfig | null>(null);
  const [yolo, setYolo] = useYoloPreference();

  useEffect(() => {
    let cancelled = false;
    void getSettingsLlm()
      .then((res) => {
        if (!cancelled) setSettings(res);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const activeProvider = settings?.providers.find((p) => p.id === settings.provider) ?? null;
  const currentModel = activeProvider?.models.find((m) => m.id === settings?.model) ?? null;
  const activeKeyless = settings !== null && (activeProvider === null || !activeProvider.authConfigured);

  const llmSeq = useRef({ model: 0, thinking: 0 });

  async function recoverLlm(
    kind: "model" | "thinking",
    mine: number,
    prev: SettingsLlmConfig,
    err: unknown,
  ): Promise<void> {
    const detail = err instanceof ApiError ? err.message : "";
    useUiStore
      .getState()
      .showToast(detail === "" ? "切换失败，已恢复原设置" : `切换失败，已恢复原设置：${detail}`, "error");
    const fresh = await getSettingsLlm().catch(() => null);
    if (llmSeq.current[kind] !== mine) return;
    const source = fresh ?? prev;
    setSettings((s) => (s === null ? s : rollbackLlmConfig(kind, s, source)));
  }

  function changeModel(composite: string): void {
    const sep = composite.indexOf("::");
    if (sep <= 0 || settings === null) return;
    const provider = composite.slice(0, sep);
    const id = composite.slice(sep + 2);
    const prev = settings;
    const mine = ++llmSeq.current.model;
    setSettings((s) => (s ? { ...s, provider, model: id } : s));
    void updateSettingsLlm({ provider, model: id }).catch((err) => recoverLlm("model", mine, prev, err));
  }

  function changeThinking(level: ThinkingLevel): void {
    if (settings === null) return;
    const prev = settings;
    const mine = ++llmSeq.current.thinking;
    setSettings((s) => (s ? { ...s, thinkingLevel: level } : s));
    void updateSettingsLlm({ thinking_level: level }).catch((err) =>
      recoverLlm("thinking", mine, prev, err),
    );
  }

  if (settings === null) return null;

  return (
    <div className="mt-2 flex items-center justify-between gap-2">
      <Select
        size="small"
        className="min-w-0 max-w-48"
        popupMatchSelectWidth={false}
        value={`${settings.provider}::${settings.model}`}
        onChange={(value) => changeModel(value)}
        title={
          activeKeyless
            ? "当前 provider 未配置 API key：请切换到其他 provider 或在设置页配置"
            : "选择模型（按 provider 分组；未配置凭证的组禁用）"
        }
        aria-label="选择模型"
        options={settings.providers
          .filter((p) => p.authConfigured || p.id === settings.provider)
          .map((p) => {
            const groupDisabled = !p.authConfigured && p.id !== settings.provider;
            return {
              label: `${p.displayName}${p.authConfigured ? "" : "（未配置）"}`,
              options: p.models.map((m) => ({
                value: `${p.id}::${m.id}`,
                label: m.displayName ?? m.id,
                disabled: groupDisabled,
              })),
            };
          })}
      />
      <div className="flex shrink-0 items-center gap-1.5">
        <Select
          size="small"
          className="w-max shrink-0"
          popupMatchSelectWidth={false}
          value={settings.thinkingLevel}
          disabled={activeKeyless || !currentModel?.reasoning}
          onChange={(value) => changeThinking(value as ThinkingLevel)}
          title="Thinking level"
          aria-label="思考强度"
          options={THINKING_LEVEL_OPTIONS.map((l) => ({ value: l, label: l }))}
        />
        <span
          className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground"
          title="回合正常结束后自动确认全部提案（含删除类），不再逐条审阅"
        >
          <Switch size="small" checked={yolo} onChange={setYolo} aria-label="自动确认提案" />
          自动确认
        </span>
      </div>
    </div>
  );
}

function sessionTitle(session: ChatSessionSummary): string {
  const name = session.name?.trim() ?? "";
  return name !== "" ? name : session.lastMessage || "（空会话）";
}

export function sessionItems(state: {
  sessions: ChatSessionSummary[] | null;
  loading: boolean;
  error: string | null;
}): ConversationItemType[] {
  if (state.loading) {
    return [{ key: SESSION_LOADING_ITEM_KEY, label: "正在加载会话…", disabled: true }];
  }
  if (state.error !== null) return [];
  const sessions = state.sessions;
  if (sessions === null || sessions.length === 0) {
    return [{ key: SESSION_EMPTY_ITEM_KEY, label: "暂无历史会话", disabled: true }];
  }
  return sessions.map((ss) => ({
    key: ss.id,
    label: (
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-sm">{sessionTitle(ss)}</span>
        <span className="truncate text-xs text-muted-foreground">
          {ss.messageCount} 条 · {formatRelativeTime(ss.updatedAt)}
        </span>
      </span>
    ),
  }));
}

export const MENU_KEY_DELETE_SESSION = "delete-session";

export const SESSION_EMPTY_ITEM_KEY = "__empty__";
export const SESSION_LOADING_ITEM_KEY = "__loading__";

export function sessionItemMenu(
  streaming: boolean,
  onDelete: (sessionId: string) => void,
): (item: ConversationItemType) => MenuProps {
  return (item) => ({
    items: [
      {
        key: MENU_KEY_DELETE_SESSION,
        label: "删除会话",
        danger: true,
        disabled: streaming,
      },
    ],
    onClick: ({ key, domEvent }) => {
      domEvent.stopPropagation();
      if (key === MENU_KEY_DELETE_SESSION) onDelete(item.key);
    },
  });
}

function SessionTitleBar({
  disabled,
  onClose,
  reserveShellToggle = false,
}: {
  disabled: boolean;
  onClose?: () => void;
  reserveShellToggle?: boolean;
}) {
  const sessions = useChatStore((s) => s.sessions);
  const sessionsLoading = useChatStore((s) => s.sessionsLoading);
  const sessionsError = useChatStore((s) => s.sessionsError);
  const loadSessions = useChatStore((s) => s.loadSessions);
  const currentSessionId = useChatStore((s) => s.currentSessionId);
  const setCurrentSession = useChatStore((s) => s.setCurrentSession);
  const newSession = useChatStore((s) => s.newSession);
  const deleteSession = useChatStore((s) => s.deleteSession);
  const streaming = useChatStore((s) => s.streaming);
  const currentSession = sessions?.find((s) => s.id === currentSessionId) ?? null;
  const title = currentSession ? sessionTitle(currentSession) : "新会话";
  const [open, setOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ChatSessionSummary | null>(null);

  const conversationItems = useMemo(
    () => sessionItems({ sessions, loading: sessionsLoading, error: sessionsError }),
    [sessions, sessionsLoading, sessionsError],
  );
  const itemMenu = useMemo(
    () =>
      sessionItemMenu(streaming, (sessionId) => {
        const target = sessions?.find((s) => s.id === sessionId) ?? null;
        if (target !== null) setDeleteTarget(target);
      }),
    [streaming, sessions],
  );

  return (
    <div
      className={cn(
        "flex h-12 shrink-0 items-center gap-1 border-b border-border pl-2.5",
        reserveShellToggle ? "pr-12" : "pr-2.5",
      )}
    >
      <MessageOutlined className="shrink-0 text-muted-foreground" />
      <AntDropdown
        disabled={disabled}
        trigger={["click"]}
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
        }}
        popupRender={() => (
          <div className="flex flex-col gap-2">
            <Conversations
              items={conversationItems}
              activeKey={currentSessionId ?? undefined}
              onActiveChange={(key) => {
                setCurrentSession(key);
                setOpen(false);
              }}
              menu={itemMenu}
              classNames={{ root: "rounded-lg bg-popover shadow-md ring-1 ring-foreground/10" }}
              styles={{
                root: { width: 320, maxHeight: 320 },
                item: { height: "auto", minHeight: 40, paddingBlock: 6 },
              }}
            />
            {sessionsError !== null && (
              <ErrorBanner
                layout="row"
                className="mx-2 mb-2"
                message="会话列表加载失败"
                onRetry={() => void loadSessions()}
              />
            )}
          </div>
        )}
      >
        <Button size="small" disabled={disabled} className="max-w-44 min-w-0">
          <span className="truncate text-sm font-medium" title={title}>
            {title}
          </span>
          <DownOutlined className="shrink-0 text-xs" />
        </Button>
      </AntDropdown>
      <Button
        color="default" variant="text"
        size="small"
        className="shrink-0"
        disabled={disabled}
        onClick={newSession}
        aria-label="新会话"
        title="新会话"
        icon={<PlusOutlined />}
      />
      {sessionsError !== null && (
        <Button
          color="default" variant="text"
          size="small"
          className="shrink-0"
          disabled={disabled || sessionsLoading}
          onClick={() => void loadSessions()}
          aria-label="重新加载会话列表"
          title="重新加载会话列表"
          icon={<ReloadOutlined />}
        />
      )}
      {onClose && (
        <Button
          color="default" variant="text"
          size="small"
          className="ml-auto shrink-0"
          onClick={onClose}
          aria-label="关闭聊天面板"
          icon={<CloseOutlined />}
        />
      )}
      {deleteTarget !== null && (
        <ConfirmDialog
          title="删除会话"
          description={`将删除会话「${sessionTitle(deleteTarget)}」及其 ${deleteTarget.messageCount} 条消息，删除后无法恢复。`}
          confirmLabel="确认删除"
          danger
          onConfirm={() => deleteSession(deleteTarget.id)}
          onClose={() => setDeleteTarget(null)}
        />
      )}
    </div>
  );
}

function DisconnectBanner() {
  const disconnected = useChatStore((s) => s.disconnected);
  const setDisconnected = useChatStore((s) => s.setDisconnected);
  const resendLast = useChatStore((s) => s.resendLast);
  if (!disconnected) return null;
  return (
    <Alert
      banner
      type="warning"
      showIcon
      message="上次会话已取消"
      action={
        <Button size="small" onClick={resendLast}>
          重新发送
        </Button>
      }
      closable
      onClose={() => setDisconnected(false)}
    />
  );
}

function ErrorBar() {
  const streamError = useChatStore((s) => s.streamError);
  const setStreamError = useChatStore((s) => s.setStreamError);
  if (!streamError) return null;
  return (
    <Alert
      banner
      type="error"
      showIcon
      message={streamError}
      closable
      onClose={() => setStreamError(null)}
    />
  );
}

function toolItemStatus(status?: "running" | "ok" | "error"): "error" | "loading" | undefined {
  if (status === "error") return "error";
  return status === "ok" ? undefined : "loading";
}

function ToolArgs({ toolName, args }: { toolName: string; args?: unknown }) {
  const [names, setNames] = useState<ResolvedNames | null>(null);
  const [resolveFailed, setResolveFailed] = useState(false);

  useEffect(() => {
    const candidates = collectIdCandidates(args);
    if (candidates.length === 0) {
      setNames({});
      return;
    }
    let cancelled = false;
    void resolveNames(candidates)
      .then((res) => {
        if (!cancelled) setNames(res.names);
      })
      .catch(() => {
        if (!cancelled) setResolveFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [args]);

  const summary = useMemo(
    () =>
      names === null ? null : summarizeToolCall(toolName, args as Record<string, unknown>, names),
    [toolName, args, names],
  );

  return (
    <div className="max-h-40 overflow-auto text-xs whitespace-pre-wrap text-muted-foreground">
      {resolveFailed || summary === null ? (
        <pre>{typeof args === "string" ? args : JSON.stringify(args ?? {}, null, 2)}</pre>
      ) : (
        <ul className="space-y-0.5">
          {summary.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function toolStatusLabel(status: "running" | "ok" | "error" | undefined): string {
  switch (status) {
    case "running":
      return "进行中";
    case "error":
      return "失败";
    case "ok":
      return "成功";
    default:
      return "已结束";
  }
}

function toolChainItems({
  calls,
  toolResults,
  liveTools,
  openKeys,
  onToggle,
}: {
  calls: unknown[];
  toolResults: Map<string, ChatMessageView>;
  liveTools?: Map<string, StreamToolRecord>;
  openKeys: ReadonlySet<string>;
  onToggle: (key: string) => void;
}): ThoughtChainItemType[] {
  return calls.map((c, i) => {
    const call = asToolCall(c);
    const callId = call.id ?? `hist-${i}`;
    const live = liveTools?.get(callId);
    const resultMsg = callId ? toolResults.get(callId) : undefined;
    const result = live?.result ?? resultMsg?.content;
    const status =
      live?.status ?? (resultMsg?.isError === true ? "error" : resultMsg ? "ok" : undefined);
    const open = openKeys.has(callId);
    const toolName = call.tool ?? call.name ?? "工具";
    const cards = parseSourceCards(toolName, result);
    return {
      key: callId,
      status: toolItemStatus(status),
      title: (
        <button
          type="button"
          aria-expanded={open}
          aria-label={`调用了 ${toolName}，${toolStatusLabel(status)}`}
          onClick={() => onToggle(callId)}
          className="flex w-full min-w-0 items-center gap-1.5 text-left text-xs text-muted-foreground"
        >
          <ToolOutlined className="shrink-0" />
          <span className="min-w-0 flex-1 truncate" style={{ fontWeight: 400 }}>
            调用了 {toolName}
          </span>
          <RightOutlined className="shrink-0 text-xs" rotate={open ? 90 : 0} />
        </button>
      ),
      content: open ? <ToolArgs toolName={toolName} args={call.args} /> : undefined,
      footer: cards === null ? undefined : <SourceCardList cards={cards} />,
    };
  });
}

export function ThinkingBlock({
  text,
  length,
  live = false,
  deferred = false,
  onRequestFull,
}: {
  text: string;
  length: number;
  live?: boolean;
  deferred?: boolean;
  onRequestFull?: () => Promise<string>;
}) {
  const [open, setOpen] = useState(live);
  const [full, setFull] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setOpen(live);
  }, [live]);

  const count = length > 0 ? length : text.length;
  const display = full ?? text;

  const toggle = (): void => {
    const next = !open;
    setOpen(next);
    if (!next || !deferred || full !== null || onRequestFull === undefined) return;
    setLoading(true);
    setFailed(false);
    void onRequestFull()
      .then((value) => setFull(value))
      .catch(() => setFailed(true))
      .finally(() => setLoading(false));
  };

  return (
    <div className="text-xs">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className="flex w-full items-center gap-1 text-left text-muted-foreground"
      >
        {open ? (
          <DownOutlined className="shrink-0 text-xs" />
        ) : (
          <RightOutlined className="shrink-0 text-xs" />
        )}
        <span className="min-w-0 truncate">思考过程 · {count} 字</span>
      </button>
      {open && (
        <div className="mt-1 max-h-48 overflow-auto border-l-2 border-input bg-muted px-2 py-1.5 text-xs whitespace-pre-wrap text-foreground/80">
          {loading ? "思维链加载中…" : failed ? "思维链加载失败" : display}
        </div>
      )}
    </div>
  );
}

export interface HistoricalProposalCall {
  id?: string;
  tool: string;
  args?: unknown;
}

export function HistoricalProposalRow({
  call,
  expanded,
  onToggle,
}: {
  call: HistoricalProposalCall;
  expanded: boolean;
  onToggle: () => void;
}) {
  const label = PROPOSAL_TYPE_LABELS[call.tool] ?? call.tool;
  const lines = useMemo(
    () => summarizePreview(call.tool, { args: call.args }, null),
    [call.tool, call.args],
  );
  const summaryLines = useMemo(() => {
    if (lines === null) return null;
    const leadOnly = lines.length === 1 && !lines[0].includes("：");
    if (leadOnly) return [];
    return lines[0] === label ? lines.slice(1) : lines;
  }, [lines, label]);
  const summaryLine = summaryLines !== null && summaryLines.length > 0 ? summaryLines[0] : null;
  const rawArgs = typeof call.args === "string" ? call.args : JSON.stringify(call.args ?? {}, null, 2);

  return (
    <div className="py-1">
      <div
        role="button"
        tabIndex={0}
        aria-expanded={expanded}
        onClick={onToggle}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onToggle();
          }
        }}
        className="flex cursor-pointer items-center gap-1.5 rounded px-1 py-1 hover:bg-primary/10"
      >
        <RightOutlined
          className={cn(
            "shrink-0 text-xs text-muted-foreground transition-transform",
            expanded && "rotate-90",
          )}
        />
        <span className="shrink-0 text-xs font-medium text-foreground">{label}</span>
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
          {summaryLine ?? "（无摘要）"}
        </span>
      </div>
      {expanded && (
        <div className="mt-1 space-y-1 pl-5">
          {summaryLines !== null && summaryLines.length > 0 ? (
            <ul className="max-h-32 space-y-0.5 overflow-auto text-xs whitespace-pre-wrap text-muted-foreground">
              {summaryLines.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          ) : (
            <pre className="max-h-32 overflow-auto text-xs whitespace-pre-wrap text-muted-foreground">
              {rawArgs}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}

export function HistoricalProposalCard({ calls }: { calls: HistoricalProposalCall[] }) {
  const [expandedRows, setExpandedRows] = useState<ReadonlySet<string>>(() => new Set());
  if (calls.length === 0) return null;
  const headerText = `历史提案 · ${calls.length} 条（只读）`;

  const toggleRow = (key: string) => {
    setExpandedRows((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  return (
    <div className="rounded-lg border border-primary/25 bg-primary/5 p-2">
      <div className="flex items-center gap-1.5">
        <BulbOutlined className="shrink-0 text-primary" />
        <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
          {headerText}
        </span>
      </div>
      <div className="mt-1 divide-y divide-hairline-soft">
        {calls.map((call, i) => {
          const rowKey = call.id ?? `hist-proposal-${i}`;
          return (
            <HistoricalProposalRow
              key={rowKey}
              call={call}
              expanded={expandedRows.has(rowKey)}
              onToggle={() => toggleRow(rowKey)}
            />
          );
        })}
      </div>
    </div>
  );
}

function historicalProposalCalls(
  toolCalls: unknown[],
  liveProposalToolCallIds?: ReadonlySet<string>,
): HistoricalProposalCall[] {
  return toolCalls
    .map(asToolCall)
    .filter(
      (call): call is ToolCallShape & { tool: string } =>
        typeof call.tool === "string" && (PROPOSAL_TOOLS as readonly string[]).includes(call.tool),
    )
    .filter((call) => call.id === undefined || liveProposalToolCallIds?.has(call.id) !== true)
    .map((call) => ({ id: call.id, tool: call.tool, args: call.args }));
}

const MARKDOWN_STREAMING = { hasNextChunk: true, incompleteMarkdown: "complete" } as const;
const MARKDOWN_DONE = { hasNextChunk: false, incompleteMarkdown: "complete" } as const;

export function BranchAlternatives({
  alternatives,
  onSelect,
}: {
  alternatives: ChatBranchPoint["alternatives"];
  onSelect: (leafId: string, continuable: boolean) => void;
}) {
  return (
    <div className="flex max-h-64 w-64 flex-col overflow-y-auto">
      {alternatives.map((alternative) => (
        <button
          key={alternative.leafId}
          type="button"
          className="flex flex-col gap-0.5 rounded px-2 py-1.5 text-left hover:bg-primary/10"
          aria-label={`预览旁支：${alternative.questionPreview || "空提问"}`}
          onClick={() => onSelect(alternative.leafId, alternative.continuable)}
        >
          <span className="truncate text-sm text-foreground">
            {alternative.questionPreview || "（空提问）"}
          </span>
          <span className="truncate text-xs text-muted-foreground">
            {alternative.answerPreview || "（无回答）"}
          </span>
          <span className="text-xs text-muted-foreground">{formatRelativeTime(alternative.createdAt)}</span>
        </button>
      ))}
    </div>
  );
}

export function MessageItem({
  message,
  toolResults,
  liveTools,
  liveProposalToolCallIds,
  streaming = false,
  canRegenerate = false,
  onRegenerate,
  canEdit = false,
  onEditSubmit,
  branchPoint,
  branchDisabled = false,
  onPreviewBranch,
}: {
  message: ChatMessageView;
  toolResults: Map<string, ChatMessageView>;
  liveTools?: Map<string, StreamToolRecord>;
  liveProposalToolCallIds?: ReadonlySet<string>;
  streaming?: boolean;
  canRegenerate?: boolean;
  onRegenerate?: () => void;
  canEdit?: boolean;
  onEditSubmit?: (text: string) => void;
  branchPoint?: ChatBranchPoint;
  branchDisabled?: boolean;
  onPreviewBranch?: (leafId: string, continuable: boolean) => void;
}) {
  const { token } = theme.useToken();
  const [openKeys, setOpenKeys] = useState<ReadonlySet<string>>(() => new Set());
  const [editing, setEditing] = useState(false);
  const toggleTool = (key: string): void =>
    setOpenKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  if (message.role === "user") {
    const content = message.content ?? "";
    return (
      <div className="flex flex-col items-end gap-1">
        <Bubble
          placement="end"
          content={content}
          editable={{ editing, okText: "重发", cancelText: "取消" }}
          onEditConfirm={(text) => {
            setEditing(false);
            if (text.trim() !== "" && text.trim() !== content.trim()) onEditSubmit?.(text);
          }}
          onEditCancel={() => setEditing(false)}
          styles={{
            content: { background: token.colorFillTertiary, color: token.colorText },
            root: { maxWidth: "85%" },
          }}
        />
        {(canEdit && !editing) || (branchPoint !== undefined && branchPoint.alternatives.length > 0) && !editing ? (
          <div className="flex items-center gap-1">
            {canEdit && !editing && (
              <Button
                color="default"
                variant="text"
                size="small"
                icon={<EditOutlined />}
                aria-label="编辑"
                title="编辑"
                onClick={() => setEditing(true)}
              />
            )}
            {branchPoint !== undefined && branchPoint.alternatives.length > 0 && !editing && (
              <Popover
                trigger="click"
                placement="bottomRight"
                content={
                  <BranchAlternatives
                    alternatives={branchPoint.alternatives}
                    onSelect={(leafId, continuable) => onPreviewBranch?.(leafId, continuable)}
                  />
                }
              >
                <Button
                  color="default"
                  variant="text"
                  size="small"
                  icon={<ForkOutlined />}
                  disabled={branchDisabled}
                  aria-label={`查看旁支（还有 ${branchPoint.alternatives.length} 条提问版本）`}
                  title={
                    branchDisabled
                      ? "本轮生成中，结束后可查看"
                      : `查看旁支（还有 ${branchPoint.alternatives.length} 条提问版本）`
                  }
                >
                  旁支 {branchPoint.alternatives.length}
                </Button>
              </Popover>
            )}
          </div>
        ) : null}
      </div>
    );
  }
  if (message.role === "tool") return null;
  const toolCalls = Array.isArray(message.toolCalls) ? message.toolCalls : [];
  const proposalCalls = historicalProposalCalls(toolCalls, liveProposalToolCallIds);
  const content = message.content ?? "";
  const liveThinking = message.thinkingText;
  const historyThinking = message.thinking ?? [];
  return (
    <div className="space-y-1.5">
      {liveThinking !== undefined && liveThinking !== "" ? (
        <ThinkingBlock text={liveThinking} length={liveThinking.length} live={message.thinkingStreaming === true} />
      ) : (
        historyThinking.map((t) => (
          <ThinkingBlock
            key={`thinking-${t.blockIndex}`}
            text={t.preview}
            length={t.length}
            deferred={t.deferred}
            onRequestFull={() =>
              getSessionThinking(message.sessionId, message.id, t.blockIndex).then((res) => res.thinking)
            }
          />
        ))
      )}
      {toolCalls.length > 0 && (
        <ThoughtChain
          items={toolChainItems({
            calls: toolCalls,
            toolResults,
            liveTools,
            openKeys,
            onToggle: toggleTool,
          })}
        />
      )}
      {content.trim() !== "" ? (
        <Bubble
          content={
            <Markdown streaming={streaming ? MARKDOWN_STREAMING : MARKDOWN_DONE}>{content}</Markdown>
          }
        />
      ) :
      null}
      {(content.trim() !== "" || canRegenerate) && (
        <div className="flex items-center gap-1">
          {content.trim() !== "" && (
            <Button
              color="default"
              variant="text"
              size="small"
              icon={<CopyOutlined />}
              aria-label="复制正文"
              title="复制正文"
              onClick={() => {
                void copyText(content).then((ok) => {
                  useUiStore.getState().showToast(
                    ok ? "已复制" : "复制失败，请手动选择文本",
                    ok ? "success" : "error",
                    "chat-copy",
                  );
                });
              }}
            />
          )}
          {canRegenerate && (
            <Button
              color="default"
              variant="text"
              size="small"
              icon={<ReloadOutlined />}
              aria-label="重新生成"
              title="重新生成"
              onClick={() => onRegenerate?.()}
            />
          )}
        </div>
      )}
      {proposalCalls.length > 0 && <HistoricalProposalCard calls={proposalCalls} />}
    </div>
  );
}

function proposalStatusText(status: ProposalCard["status"]): string | null {
  switch (status) {
    case "pending":
      return "待处理";
    case "confirmed":
      return "✓ 已确认";
    case "rejected":
      return "已拒绝";
    case "stale":
      return "⚠ 已失效";
    default:
      return null;
  }
}

export function ProposalRow({
  proposal,
  expanded,
  onToggle,
}: {
  proposal: ProposalCard;
  expanded: boolean;
  onToggle: () => void;
}) {
  const confirmProposal = useChatStore((s) => s.confirmProposal);
  const rejectProposal = useChatStore((s) => s.rejectProposal);
  const proposalBatchRunning = useChatStore((s) => s.proposalBatchRunning);
  const label = PROPOSAL_TYPE_LABELS[proposal.type] ?? proposal.type;
  const busy =
    proposal.status !== "pending" || proposal.processing === true || proposalBatchRunning;

  const [names, setNames] = useState<ResolvedNames | null>(null);
  const [resolveFailed, setResolveFailed] = useState(false);
  useEffect(() => {
    const preview = proposal.preview;
    if (typeof preview !== "object" || preview === null) return;
    const obj = preview as Record<string, unknown>;
    const candidates: string[] = [];
    if (typeof obj.args === "object" && obj.args !== null) {
      candidates.push(...collectIdCandidates(obj.args));
    }
    if (Array.isArray(obj.changes)) {
      for (const c of obj.changes) {
        if (typeof c === "object" && c !== null && typeof (c as { id?: unknown }).id === "string") {
          candidates.push((c as { id: string }).id);
        }
      }
    }
    if (candidates.length === 0) return;
    let cancelled = false;
    setNames(null);
    setResolveFailed(false);
    void resolveNames(candidates)
      .then((res) => {
        if (!cancelled) setNames(res.names);
      })
      .catch(() => {
        if (!cancelled) setResolveFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [proposal.preview]);

  const previewLines = useMemo(
    () => summarizePreview(proposal.type, proposal.preview, names),
    [proposal.type, proposal.preview, names],
  );
  const showRawPreview =
    proposal.preview !== undefined &&
    (resolveFailed || (previewLines === null && typeof proposal.preview !== "string"));
  const summaryLine = previewLines !== null && previewLines.length > 0 ? previewLines[0] : null;
  const statusText = proposalStatusText(proposal.status);

  return (
    <div className="py-1">
      <div
        role="button"
        tabIndex={0}
        aria-expanded={expanded}
        onClick={onToggle}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onToggle();
          }
        }}
        className="flex cursor-pointer flex-wrap items-center gap-x-1.5 gap-y-1 rounded px-1 py-1 hover:bg-primary/10"
      >
        <RightOutlined
          className={cn(
            "shrink-0 text-xs text-muted-foreground transition-transform",
            expanded && "rotate-90",
          )}
        />
        <span className="shrink-0 text-xs font-medium text-foreground">{label}</span>
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
          {summaryLine ?? "（无预览）"}
        </span>
        {statusText !== null && (
          <span
            className={cn(
              "shrink-0 text-xs",
              proposal.status === "confirmed" && "text-primary",
              proposal.status === "stale" && "text-destructive",
              (proposal.status === "pending" || proposal.status === "rejected") &&
                "text-muted-foreground",
            )}
            title={proposal.status === "stale" ? "数据已变化，此提案已失效" : undefined}
          >
            {statusText}
          </span>
        )}
        <span className="ml-auto flex shrink-0 gap-1">
          <Button
            size="small"
            type="primary"
            disabled={busy}
            onClick={(e) => {
              e.stopPropagation();
              void confirmProposal(proposal.proposalId);
            }}
          >
            确认
          </Button>
          <Button
            size="small"
            disabled={busy}
            onClick={(e) => {
              e.stopPropagation();
              void rejectProposal(proposal.proposalId);
            }}
          >
            拒绝
          </Button>
        </span>
      </div>
      {expanded && (
        <div className="mt-1 space-y-1 pl-5">
          {previewLines !== null && (
            <ul className="max-h-32 space-y-0.5 overflow-auto text-xs whitespace-pre-wrap text-muted-foreground">
              {previewLines.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          )}
          {showRawPreview && (
            <pre className="max-h-32 overflow-auto text-xs whitespace-pre-wrap text-muted-foreground">
              {typeof proposal.preview === "string"
                ? proposal.preview
                : JSON.stringify(proposal.preview, null, 2)}
            </pre>
          )}
          {proposal.status === "stale" && (
            <FieldError>数据已变化，此提案已失效</FieldError>
          )}
        </div>
      )}
    </div>
  );
}

export function ProposalCardView({ proposals }: { proposals: ProposalCard[] }) {
  const confirmAllProposals = useChatStore((s) => s.confirmAllProposals);
  const rejectAllProposals = useChatStore((s) => s.rejectAllProposals);
  const proposalBatchRunning = useChatStore((s) => s.proposalBatchRunning);
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(() => new Set());
  const pendingCount = proposals.filter(isProposalActionable).length;
  const headerText = `本轮提案 · ${proposals.length} 条（${pendingCount} 待处理）`;
  const batchDisabled = pendingCount === 0 || proposalBatchRunning;

  const toggleRow = (proposalId: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(proposalId)) next.delete(proposalId);
      else next.add(proposalId);
      return next;
    });
  };

  if (proposals.length === 0) return null;

  return (
    <div className="rounded-lg border border-primary/25 bg-primary/5 p-2">
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
        <BulbOutlined className="shrink-0 text-primary" />
        <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
          {headerText}
        </span>
        <span className="ml-auto flex shrink-0 gap-1">
          <Button
            size="small"
            type="primary"
            disabled={batchDisabled}
            loading={proposalBatchRunning}
            onClick={() => void confirmAllProposals()}
          >
            全部确认
          </Button>
          <Button
            size="small"
            disabled={batchDisabled}
            onClick={() => void rejectAllProposals()}
          >
            全部拒绝
          </Button>
        </span>
      </div>
      <div className="mt-1 divide-y divide-hairline-soft">
        {proposals.map((proposal) => (
          <ProposalRow
            key={proposal.proposalId}
            proposal={proposal}
            expanded={expandedIds.has(proposal.proposalId)}
            onToggle={() => toggleRow(proposal.proposalId)}
          />
        ))}
      </div>
    </div>
  );
}

function FocusBar() {
  const focusContext = useChatStore((s) => s.focusContext);
  const clearFocusContext = useChatStore((s) => s.clearFocusContext);
  const outline = useProjectStore((s) => s.outline);
  const config = useProjectStore((s) => s.config);
  const [resolvedName, setResolvedName] = useState<string | null | undefined>(undefined);
  const deductionCount = useMemo(
    () =>
      outline === null || config === null
        ? undefined
        : buildDeductionMarks(outline, config.deductionNodes).length,
    [outline, config],
  );
  const targetId = focusContext?.focus_entity_id ?? focusContext?.focus_node_id ?? null;

  useEffect(() => {
    setResolvedName(undefined);
    if (targetId === null) return;
    let cancelled = false;
    void resolveNames([targetId])
      .then((res) => {
        if (!cancelled) setResolvedName(res.names[targetId]?.name ?? null);
      })
      .catch(() => {
        if (!cancelled) setResolvedName(null);
      });
    return () => {
      cancelled = true;
    };
  }, [targetId]);

  if (!focusContext) return null;
  return (
    <div className="flex shrink-0 items-center gap-1.5 border-t border-border bg-muted px-3 py-1.5">
      <Tag
        icon={<BulbOutlined />}
        closable
        onClose={(e) => {
          e.preventDefault();
          clearFocusContext();
        }}
        style={{ marginInlineEnd: 0 }}
      >
        正在讨论：{focusLabel(focusContext, resolvedName, deductionCount)}
      </Tag>
    </div>
  );
}

export function BranchPreviewBannerView({
  continuing,
  continuable,
  busy,
  onClose,
  onContinue,
}: {
  continuing: boolean;
  continuable: boolean;
  busy: boolean;
  onClose: () => void;
  onContinue: () => void;
}) {
  return (
    <div className="flex shrink-0 items-center gap-2 border-b border-border bg-muted px-3 py-1.5">
      <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
        正在查看旧分支 · 不会改变当前对话
      </span>
      <Button color="default" variant="text" size="small" disabled={busy} onClick={onClose}>
        回到当前对话
      </Button>
      <Button
        type="primary"
        size="small"
        disabled={busy || continuing || !continuable}
        title={continuable ? undefined : "该分支末端是工具结果或未完成的工具调用，不能继续"}
        onClick={onContinue}
      >
        从这条分支继续
      </Button>
    </div>
  );
}

function BranchPreviewBanner() {
  const previewLeafId = useChatStore((s) => s.previewLeafId);
  const previewContinuable = useChatStore((s) => s.previewContinuable);
  const continuingFromLeafId = useChatStore((s) => s.continuingFromLeafId);
  const streaming = useChatStore((s) => s.streaming);
  const messagesLoading = useChatStore((s) => s.messagesLoading);
  const closeBranchPreview = useChatStore((s) => s.closeBranchPreview);
  const continueFromPreview = useChatStore((s) => s.continueFromPreview);
  if (previewLeafId === null) return null;
  return (
    <BranchPreviewBannerView
      continuing={continuingFromLeafId !== null}
      continuable={previewContinuable}
      busy={streaming || messagesLoading}
      onClose={closeBranchPreview}
      onContinue={continueFromPreview}
    />
  );
}

export function BranchContinueChip({ onClose }: { onClose: () => void }) {
  return (
    <div className="flex shrink-0 items-center gap-1 px-1 pb-1.5">
      <Tag
        closable
        onClose={(e) => {
          e.preventDefault();
          onClose();
        }}
        style={{ marginInlineEnd: 0 }}
      >
        将从旧分支继续
      </Tag>
    </div>
  );
}

export function ComposerArea() {
  return (
    <>
      <FocusBar />
      <InputArea />
    </>
  );
}

export function renderSenderSuffix(
  oriNode: ReactNode,
  components: { LoadingButton: ComponentType<ButtonProps> },
  streaming: boolean,
): ReactNode {
  if (!streaming) return oriNode;
  const LoadingButton = components.LoadingButton;
  return <LoadingButton aria-label="停止生成" title="停止生成" />;
}

function InputArea() {
  const [text, setText] = useState("");
  const streaming = useChatStore((s) => s.streaming);
  const sendMessage = useChatStore((s) => s.sendMessage);
  const stopStreaming = useChatStore((s) => s.stopStreaming);
  const focusInputSeq = useChatStore((s) => s.focusInputSeq);
  const previewLeafId = useChatStore((s) => s.previewLeafId);
  const continuingFromLeafId = useChatStore((s) => s.continuingFromLeafId);
  const cancelBranchContinue = useChatStore((s) => s.cancelBranchContinue);
  const previewLocked = previewLeafId !== null && continuingFromLeafId === null;
  const senderRef = useRef<ComponentRef<typeof Sender> | null>(null);
  useEffect(() => {
    if (focusInputSeq > 0) senderRef.current?.inputElement?.focus();
  }, [focusInputSeq]);

  return (
    <div className="shrink-0 border-t border-border px-3 py-3">
      {continuingFromLeafId !== null && <BranchContinueChip onClose={cancelBranchContinue} />}
      <Sender
        ref={senderRef}
        value={text}
        onChange={(value) => setText(value)}
        onSubmit={(value) => {
          const trimmed = value.trim();
          if (trimmed === "" || streaming || previewLocked) return;
          sendMessage(trimmed);
          setText("");
        }}
        disabled={previewLocked}
        placeholder={
          previewLocked
            ? "正在查看旧分支 · 回到当前对话或从这条分支继续后可输入"
            : streaming
              ? "AI 思考中…"
              : "输入消息…"
        }
        loading={streaming}
        onCancel={() => stopStreaming()}
        suffix={(ori, { components }) => renderSenderSuffix(ori, components, streaming)}
      />
      <ComposerConfigRow />
      <SessionStatusBar />
    </div>
  );
}

export const STICK_BOTTOM_THRESHOLD_PX = 32;

export function isNearBottom(el: {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
}): boolean {
  return el.scrollHeight - el.scrollTop - el.clientHeight <= STICK_BOTTOM_THRESHOLD_PX;
}

export function StatusNote({ note }: { note: string | null }) {
  return note === null ? null : <p className="text-xs text-muted-foreground">{note}</p>;
}

function MessageList({ disabled }: { disabled: boolean }) {
  const messages = useChatStore((s) => s.messages);
  const messagesLoading = useChatStore((s) => s.messagesLoading);
  const streaming = useChatStore((s) => s.streaming);
  const regenerateLast = useChatStore((s) => s.regenerateLast);
  const editLastUser = useChatStore((s) => s.editLastUser);
  const statusNote = useChatStore((s) => s.statusNote);
  const branchPoints = useChatStore((s) => s.branchPoints);
  const previewLeafId = useChatStore((s) => s.previewLeafId);
  const openBranchPreview = useChatStore((s) => s.openBranchPreview);
  const previewing = previewLeafId !== null;
  const streamTools = useChatStore((s) => s.streamTools);
  const proposals = useChatStore((s) => s.proposals);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const prevStreamingRef = useRef(streaming);
  const prevLoadingRef = useRef(messagesLoading);

  const lastAssistantIndex = useMemo(() => {
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      if (messages[index]?.role === "assistant") return index;
    }
    return -1;
  }, [messages]);

  const lastUserIndex = useMemo(() => {
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      if (messages[index]?.role === "user") return index;
    }
    return -1;
  }, [messages]);

  const toolResults = useMemo(() => {
    const map = new Map<string, ChatMessageView>();
    for (const m of messages) {
      if (m.role === "tool" && m.toolCallId) map.set(m.toolCallId, m);
    }
    return map;
  }, [messages]);

  const liveTools = useMemo(() => new Map(streamTools.map((t) => [t.id, t])), [streamTools]);

  const branchPointByMessageId = useMemo(
    () => new Map(branchPoints.map((point) => [point.messageId, point])),
    [branchPoints],
  );

  const liveProposalToolCallIds = useMemo(() => {
    const ids = new Set<string>();
    for (const proposal of proposals) {
      if (proposal.toolCallId !== undefined) ids.add(proposal.toolCallId);
    }
    return ids;
  }, [proposals]);

  useEffect(() => {
    if ((streaming && !prevStreamingRef.current) || (messagesLoading && !prevLoadingRef.current)) {
      stickRef.current = true;
    }
    prevStreamingRef.current = streaming;
    prevLoadingRef.current = messagesLoading;
  }, [streaming, messagesLoading]);

  const tail = messages.length;
  useEffect(() => {
    const el = scrollRef.current;
    if (el && stickRef.current) el.scrollTop = el.scrollHeight;
  }, [tail, messages, messagesLoading, streamTools.length, proposals.length, statusNote]);

  const showThinking =
    streaming &&
    messages.length > 0 &&
    messages[messages.length - 1].role === "assistant" &&
    (messages[messages.length - 1].content ?? "").trim() === "";

  if (disabled) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 p-4">
        <MessageOutlined className="text-2xl text-muted-foreground/70" />
        <p className="text-sm text-muted-foreground/70">打开项目后可用</p>
      </div>
    );
  }

  if (messagesLoading) {
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-3 p-4">
        {[0, 1].map((i) => (
          <div
            key={i}
            className={cn(skeletonClass, "rounded-lg bg-muted/60")}
            style={{ height: 40, width: i % 2 ? "70%" : "90%" }}
          />
        ))}
      </div>
    );
  }

  const empty = messages.length === 0 && streamTools.length === 0 && proposals.length === 0;
  return (
    <div
      ref={scrollRef}
      onScroll={(e) => {
        stickRef.current = isNearBottom(e.currentTarget);
      }}
      className="min-h-0 flex-1 overflow-y-auto px-3 py-3"
    >
      {empty ? (
        <div className="flex h-full flex-col items-center justify-center gap-1.5 p-4 text-center">
          <MessageOutlined className="text-2xl text-muted-foreground/70" />
          <p className="text-sm text-muted-foreground">试试问：这个设定有没有漏洞？</p>
          <p className="text-sm text-muted-foreground">第 4 章剧情往哪走合理？</p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {messages.map((m, index) => (
            <MessageItem
              key={m.id}
              message={m}
              canRegenerate={
                !streaming &&
                !messagesLoading &&
                !previewing &&
                m.role === "assistant" &&
                index === lastAssistantIndex
              }
              onRegenerate={regenerateLast}
              canEdit={
                !streaming && !messagesLoading && !previewing && m.role === "user" && index === lastUserIndex
              }
              onEditSubmit={editLastUser}
              branchPoint={m.role === "user" ? branchPointByMessageId.get(m.id) : undefined}
              branchDisabled={streaming || messagesLoading}
              onPreviewBranch={openBranchPreview}
              streaming={streaming && m.id === messages[messages.length - 1]?.id}
              toolResults={toolResults}
              liveTools={m.id === messages[messages.length - 1]?.id ? liveTools : undefined}
              liveProposalToolCallIds={liveProposalToolCallIds}
            />
          ))}
          {showThinking && <Bubble loading content="" />}
          <StatusNote note={statusNote} />
          {proposals.length > 0 && <ProposalCardView proposals={proposals} />}
        </div>
      )}
    </div>
  );
}

function ChatPanelBody({
  onClose,
  reserveShellToggle = false,
}: {
  onClose?: () => void;
  reserveShellToggle?: boolean;
}) {
  const config = useProjectStore((s) => s.config);
  const disabled = !config;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <SessionTitleBar
        disabled={disabled}
        onClose={onClose}
        reserveShellToggle={reserveShellToggle}
      />
      {!disabled && (
        <>
          <DisconnectBanner />
          <ErrorBar />
          <BranchPreviewBanner />
        </>
      )}
      <MessageList disabled={disabled} />
      {!disabled && <ComposerArea />}
    </div>
  );
}

export function ChatPanel({
  open,
  onClose,
  width,
  reserveShellToggle = false,
}: {
  open: boolean;
  onClose: () => void;
  width?: number;
  reserveShellToggle?: boolean;
}) {
  const isDesktop = useMediaQuery("(min-width: 1024px)");

  if (isDesktop) {
    return (
      <aside
        className="flex min-w-0 flex-[4_1_40%] flex-col border-l border-border bg-background"
        style={
          width !== undefined ? { flex: `0 1 ${width}px`, minWidth: CHAT_MIN_WIDTH } : undefined
        }
      >
        <ChatPanelBody reserveShellToggle={reserveShellToggle} />
      </aside>
    );
  }

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50">
      <div className="absolute inset-0 animate-in bg-foreground/40 fade-in" onClick={onClose} />
      <div className="absolute inset-y-0 right-0 w-[85vw] max-w-md animate-in border-l border-border bg-background shadow-xl duration-300 slide-in-from-right">
        <ChatPanelBody onClose={onClose} />
      </div>
    </div>
  );
}
