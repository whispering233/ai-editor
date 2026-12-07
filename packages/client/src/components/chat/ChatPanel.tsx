// 右栏 ChatPanel（U5）：
// 常驻右栏（桌面态宽度 = clamp(视口×40%, 240, 960)，中栏吸收剩余——1:5:4 在 1600-2400 视口精确成立，
// 见 DESIGN.md §Layout），<1024px 折叠为抽屉（fixed + 遮罩，开关在 main-toolbar 右侧）
// 结构（自上而下）：会话标题行（下拉切换同项目会话 + 新会话）→ 断连横幅 → 错误条 →
// 消息流（user 气泡 / assistant 无气泡宋体排版 / 历史与运行态工具行同位置（一条 ThoughtChain）——
// 消息内 思考 → 工具行 → 正文 → 动作条（有正文时）→ 历史提案卡，见 DESIGN.md `chat-message-stream` / 动作条 / 提案卡）→
// focus 小条 → 输入区（Enter 发送 / Shift+Enter 换行）
// 无项目打开时整体禁用（灰显 + 「打开项目后可用」，不请求会话数据，「位置与形态」）
// S7 数据源已接入（S8.1 联调完成）：proposals（提案卡）/ streamTools（运行态工具结果与状态）
// 由 SSE 事件经 store 瞬态字段自动填充渲染；提案确认/拒绝已接 S7.5 真实 API（S8.2 解锁，
// store 驱动状态迁移：confirmed/rejected/stale 终态 + 404 移除卡片）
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

// ============ 文案映射（会话切换/提案卡/focus 小条） ============
// 会话相对时间用 shared formatRelativeTime（Sidebar/Dashboard 同源；≥30 天回退绝对时间，非法输入原样返回）

/** 提案 type → 中文标题（「提案卡片」；未知 type 显示原始名）
 * 覆盖 = packages/tools 实际注册的全部 propose_*（17 个；工具清单见 docs/api/tool-calling.md），
 * 新增提案工具时同步补一行（chat-panel.test.tsx 有全集断言）。 */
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
  // F9 + G2 修订：时间轴 AI 排序提案（propose_reorder_timepoints 取代 propose_reorder_events——
  // 事件不再带 time_label，语义序载体为时间点实体，见 「AI 排序入口」）
  propose_reorder_timepoints: "重排时间轴时间点",
  propose_create_reference: "新建参考资料",
};

/** focus 实体类型 → 中文（focus 小条展示；未知类型显示原文） */
const FOCUS_TYPE_LABELS: Record<string, string> = {
  character: "角色",
  setting: "设定",
  location: "地点",
  hook: "伏笔",
  event: "事件",
  timepoint: "时间点",
  reference: "参考资料",
};

/**
 * focus 小条文案（C2，用户反馈 #2：不再直显裸 entity id）。
 * name 三态：string = names/resolve 解析出的名称；null = 解析失败（退 id，信息不丢）；
 * undefined = 解析中（只显示类型名，不闪 id）。无类型时仅显示名称，皆空 → 「当前内容」。
 * 推演形态：注入的是标记**集合**而非单条对象（无名称可解析）⇒ 只显标记数
 * （`deductionCount` = 项目**可见**标记数，与门控/服务端注入同口径）；未加载 → 省略数字
 * （不显「0 个」这种假值），也不走 names/resolve。
 */
export function focusLabel(ctx: FocusContext, name?: string | null, deductionCount?: number): string {
  // 筹备形态不是「对象」，没有名称可解析；它也不依赖边界集合，先于 focus_deduction 判定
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

/** 防御性读取历史工具调用字段（tool_calls JSON 列形状见，未知形状容错） */
interface ToolCallShape {
  id?: string;
  tool?: string;
  name?: string;
  args?: unknown;
}
/**
 * 渲染层多形态归一（修历史行展开显示 `{}`）。三种输入，同一输出（内部形状）：
 * - **服务端投影形状** `{ id, name, arguments }`：SSE `message_end` 帧与历史接口的**同一份投影**
 *   （`agent/src/runtime/message-projection.ts` 的 `projectAssistantMessage`——pi 原生 toolCall 块
 *   `{ type: "toolCall", id, name, arguments }` 只去掉 `type`，`arguments` 已是对象）；
 * - **运行态内部形状** `{ id, tool, args }`：`tool_execution_start` 帧并入流式消息的条目；
 * - LLM wire 形状 `{ id, type: "function", function: { name, arguments } }`（arguments 为 JSON 串，
 *   parse 失败保留原文——原始渲染兜底）。
 */
export const asToolCall = (c: unknown): ToolCallShape => {
  if (typeof c !== "object" || c === null) return {};
  const wire = c as {
    id?: string;
    type?: string;
    name?: string;
    arguments?: unknown;
    function?: { name?: string; arguments?: unknown };
  };
  // 投影形状与 wire 形状都以 `name` + `arguments`（而非 `tool` + `args`）为名
  if (wire.function !== undefined || typeof wire.name === "string") {
    const raw = wire.function === undefined ? wire.arguments : wire.function.arguments;
    let args: unknown = raw;
    if (typeof raw === "string") {
      try {
        args = JSON.parse(raw);
      } catch {
        // parse 失败（非常规 JSON）保留原串，渲染兜底展示原文
      }
    }
    const name = wire.function === undefined ? wire.name : wire.function.name;
    return { id: wire.id, tool: name, name, args };
  }
  return wire as ToolCallShape;
};

// ============ 输入区配置行：模型选择 + 思考强度 ============
// 位置：输入框正下方（用户反馈 #1——原先占着标题行下方，白占消息流高度）；两端对齐（反馈 #2）
// 回归纯配置：占用条已随会话状态栏下移一行（DESIGN.md `session-status-bar`——观测层与交互控件分层）

/** 思考强度档位（参考 pi ThinkingLevel：off/minimal/low/medium/high/xhigh/max；显示英文原文） */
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

  // 挂载后拉取 LLM 设置（激活 provider + 各家模型目录/key 状态 + 思考强度；失败静默——配置行降级隐藏）；
  // 无项目时本组件不渲染（父层 `!disabled`），故不需要 disabled 透传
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

  // 当前激活 provider 及其模型（撞名模型靠 provider 消歧——value 用 `${provider}::${model}` 复合）
  const activeProvider = settings?.providers.find((p) => p.id === settings.provider) ?? null;
  const currentModel = activeProvider?.models.find((m) => m.id === settings?.model) ?? null;
  /** 激活 provider 无有效 key → 整条工具条禁用（提示去设置页配 key） */
  const activeKeyless = settings !== null && (activeProvider === null || !activeProvider.authConfigured);

  /** 配置写入的请求序号（每字段一条）：回读落地前比对，旧请求的失败不得盖回用户新选的值 */
  const llmSeq = useRef({ model: 0, thinking: 0 });

  /** 写入失败收尾：**每次都 toast**（静默失败 = 用户以为已切换，下一轮仍用旧配置）
   *  + **只写回本次请求的字段**（整份 setSettings 会盖掉另一字段在途的成功值）；
   *  该字段已有更新的请求（序号变了）则放弃回写。
   *  回读失败（断网）→ 退回本次写入前的本地快照，不留一个假的“已切换”值。 */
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

  /** 切换模型（选中即激活 provider+model 一对——跨 provider 选择时 key 来源同步切换） */
  function changeModel(composite: string): void {
    const sep = composite.indexOf("::");
    if (sep <= 0 || settings === null) return;
    const provider = composite.slice(0, sep);
    const id = composite.slice(sep + 2);
    const prev = settings;
    const mine = ++llmSeq.current.model;
    setSettings((s) => (s ? { ...s, provider, model: id } : s)); // 乐观更新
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

  if (settings === null) return null; // 设置未拉取：不阻塞聊天

  return (
    <div className="mt-2 flex items-center justify-between gap-2">
      <Select
        size="small"
        // 宽度：按内容自适应（模型名自然宽实测 135px），上限 192px；窄栏由 min-w-0 允许收缩
        className="min-w-0 max-w-48"
        // 浮层不跟随触发器宽度——跟随即截断（旧实现 112px 触发器把 DeepSeek V4 Flash 掐成 DeepSe…）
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
          // pi 全量 provider（家数与模型数都很大，随 pi 版本变）：下拉只列**已配置认证**的组 + 当前激活组
          // （未配置的组整组不可选，列出来只会把下拉撑成不可用；设置页负责引导录入 key）
          .filter((p) => p.authConfigured || p.id === settings.provider)
          .map((p) => {
            // 激活 provider 的组恒可选（无 key 时也允许切走/停留——防困死）；其余无 key 组禁用
            // （antd 分组对象无 disabled——组级禁用下推到组内每个 option）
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
          // 同模型选择：浮层不跟随触发器宽度（跟随即截断——62.75px 触发器把 `minimal`/`medium`/`xhigh` 截成 `m…`/`xh…`）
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

// ============ 会话标题行：下拉切换同项目会话 + [新会话] ============
// - 为什么不用 `AntDropdown + Menu`：**Dropdown 自带一套 menu 样式，不吃 `Menu` 组件 token**
//   （`antd/es/dropdown/style/index.js` 的 `&-selected { backgroundColor: controlItemBgActive }`），
//   而 `controlItemBgActive` = 派生 `colorPrimaryBg`——本仓主色 seed 是深墨 #37352f，实测选中面
//   `rgb(120,119,113)` 压 `rgb(55,53,47)` 字 = 对比度 ~1.9:1 不可读（即用户报的「选中会话看不清字」）。
// - x `Conversations` 的选中/悬浮面走全局 `colorBgTextHover`（6% 黑灰面）+ `colorText` 字色，可读。

/**
 * 会话显示标题（列表项 / 标题按钮 / 删除确认框共用）：**会话名优先**（pi `session_info` 条目），
 * 其次末条摘要，最后「（空会话）」。
 */
function sessionTitle(session: ChatSessionSummary): string {
  const name = session.name?.trim() ?? "";
  return name !== "" ? name : session.lastMessage || "（空会话）";
}

/**
 * 会话列表项（导出供渲染走查测试）：两行 = 标题 + 「条数 · 相对时间」。
 * **失败不伪装成列表项**：`sessions === null` 同时意味着「未加载」与「加载失败」，
 * 只能靠 store 的 `sessionsLoading` / `sessionsError` 区分；`loading` 优先（在途时不并发报失败）。
 * 失败态由弹层内的 `ErrorBanner`（`onRetry` 就地重拉）承载，本函数返回**空数组**——
 * 会话项只由真实会话构成，不造失败占位项。
 * **占位项必须 `disabled`**：x `Conversations` 的 `menu` 是**整列表**属性（`Item.js` 只要
 * `!disabled && menu` 就渲染触发器），非 `disabled` 占位项会白得一个「删除会话」菜单，
 * 而它没有对应会话（`sessions?.find(...)` 落空 = 静默无操作）。
 */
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

/** 会话项菜单唯一项 key（导出供测试断言） */
export const MENU_KEY_DELETE_SESSION = "delete-session";

/** 会话列表占位项 key：空态 / 加载中（哨兵值，不得与会话 id 撞——会话 id 是不透明值） */
export const SESSION_EMPTY_ITEM_KEY = "__empty__";
export const SESSION_LOADING_ITEM_KEY = "__loading__";

/**
 * 会话项操作菜单（DESIGN.md `chat-session-item-menu`；导出供渲染走查测试）：
 * 仅一项「删除会话」（antd danger 样式由 token 派发）；禁用条件 = `streaming`（在途生成，
 * 服务端 409 `SESSION_BUSY` 兜底）。
 * 浮层面由 x 的内部 Dropdown 承担（canvas 面 = `colorBgElevated`）。
 */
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
 // 阻止冒泡：菜单点击不得触发会话项选中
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
  /** 小屏抽屉关闭（仅抽屉传入） */
  onClose?: () => void;
  /** 顶行右端让出视口顶带右纽的 48px 槽位（桌面静态右栏 = true） */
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
  // 当前会话 = 列表中 id 匹配项；未选（null）/ 列表未加载 / 不在列表 → 新会话
  const currentSession = sessions?.find((s) => s.id === currentSessionId) ?? null;
  const title = currentSession ? sessionTitle(currentSession) : "新会话";
  /** 弹层开关（自定义弹层不经 Menu 上报点击，不会自动关——选中项后手动关） */
  const [open, setOpen] = useState(false);
  /** 待删除会话（非 null 时渲染二次确认对话框） */
  const [deleteTarget, setDeleteTarget] = useState<ChatSessionSummary | null>(null);

  const conversationItems = useMemo(
    () => sessionItems({ sessions, loading: sessionsLoading, error: sessionsError }),
    [sessions, sessionsLoading, sessionsError],
  );
  // 菜单由每项自行渲染（键由项回调透传）；菜单项按 streaming 禁用（服务端 409 兼底）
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
        // 弹层 = x Conversations（项高 40px 是 x 默认值，本项目两行内容用 styles.item 抬到 auto）
        // 浮层面自补：旧的路由是 `AntDropdown + Menu`，那层面由 `.ant-dropdown-menu` 提供——换成 Conversations
        // 后弹层根只剩定位（背景透明、padding 0），故按 `ui/context-menu.tsx` 的同一套自绘浮层类补上
        // （bg-popover / shadow-md / ring-1 = DESIGN.md `dropdown-panel`：canvas 面 + 1px hairline + 仅浮层才有的阴影）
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
            {/* 失败面：错误条（唯一 primitive，键盘可达的真按钮）落在弹层内，不造失败占位项 */}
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
      {/* 会话列表加载失败才现的重试钮（弹层未打开也能重试；项目未打开 / 在途重拉时 disabled） */}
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
      {/* 删除会话二次确认（DESIGN.md `chat-session-item-menu`：danger + 「删除后无法恢复」）；
          onConfirm 抛错时对话框保持打开并显示错误，仅成功才关闭 */}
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

// ============ 断连横幅：60s 无事件 / 流中断 → 「上次会话已取消」+ [重新发送]（「断连」） ============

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

// ============ 错误条：error 事件 / 服务未就绪 / 网络失败（「错误态」） ============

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

// ============ 工具调用链（历史 assistant.toolCalls 与运行时 streamTools 共用） ============

/** 工具行的 ThoughtChain 状态：只给「进行中 / 失败」染色——成功不传（x 会把整行文字染成
 * colorSuccess，一轮五六个调用就把右栏刷成一片绿；成功 = 常态，不需信号）。
 * `status` 缺省 = 尚无结果（既无本轮 live 记录、也无配对的 tool 消息）⇒ loading。 */
function toolItemStatus(status?: "running" | "ok" | "error"): "error" | "loading" | undefined {
  if (status === "error") return "error";
  return status === "ok" ? undefined : "loading";
}

/** 展开区的参数摘要：**挂载即解析**（展开才请求，收起即卸载重置）；id 经 names/resolve 换名称，
 * 未知工具 / 解析请求失败 → 原始 JSON 兜底（不丢信息）。 */
function ToolArgs({ toolName, args }: { toolName: string; args?: unknown }) {
  /** null = 解析中（id 字段暂省略，完成后补全） */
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

  // 摘要行：names=null（解析中）时 id 字段省略、非 id 字段照常（解析完成后自动补全）
  const summary = useMemo(
    () =>
      names === null ? null : summarizeToolCall(toolName, args as Record<string, unknown>, names),
    [toolName, args, names],
  );

  return (
    <div className="max-h-40 overflow-auto text-xs whitespace-pre-wrap text-muted-foreground">
      {/* 摘要渲染优先；未知工具 / 解析请求失败 → 原始 JSON 兜底 */}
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

/** 一条 assistant 消息的全部工具调用 → ThoughtChain 项（顺序 = 调用顺序，链线把它们串起来）。
 * **不用 x 的 `collapsible`**：它的折叠头是 `<div onClick>`，无 `role`/`tabIndex`/`aria-expanded`
 * （键盘不可操作）⇒ 折叠态由我们自己的 `<button>` + 条件 `content` 承担（让掉它的折叠动画）。
 * 折叠头之下另有联网来源卡片（`chat-source-cards`）：进 `footer`——该槽位**恒显**，无需展开。 */
/** 工具行状态的中文可访问名（x 的状态轴只有英文图标名；成功在视觉上刻意不染色，读屏只能从这里得知） */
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
    // 结果状态：显式 `status` 优先（运行态来自本轮事件；历史行由 tool 消息推导）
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
          {/* 标题容器由 x 给 500 字重（`.ant-thought-chain-node-title`）：压回常规走内联，
              不去覆盖它的内部类 */}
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

// ============ 思维链（DESIGN.md `thinking-block`：默认折叠为一行摘要，本轮流式期间自动展开） ============

/**
 * 思维链块（导出供渲染走查测试）。两种数据形态共用一套渲染：
 * - **流式轮**（`live`）：文本由 `thinking_delta` 在客户端累积（全量），本轮流式期间自动展开、
 *   本轮结束自动折叠（轮级：中途的工具调用/后续 LLM 调用不折叠，见 `chat.ts` 的 thinkingStreaming）；
 * - **历史回看**（`deferred`）：只有 240 字预览（`docs/api/80-api-chat.md` 按需端点契约），
 *   点展开才拉全文（带加载/失败态）。
 * 视觉：折叠 = 一行 caption + chevron（tertiary 字色，无底色无描边）；
 * 展开 = surface-soft 底 + 左侧 2px hairline-strong 竖线 + 限高 200px。
 */
export function ThinkingBlock({
  text,
  length,
  live = false,
  deferred = false,
  onRequestFull,
}: {
  /** 当前可见文本（live = 全量累积；历史 = 预览） */
  text: string;
  /** 原文总字数（摘要行展示；缺省回落当前文本长度） */
  length: number;
  /** 流式进行中（自动展开；结束后自动折叠） */
  live?: boolean;
  /** 全文未拉取（展开时调 onRequestFull） */
  deferred?: boolean;
  /** 拉全文（返回全文文本；抛错 → 失败态） */
  onRequestFull?: () => Promise<string>;
}) {
  const [open, setOpen] = useState(live);
  const [full, setFull] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  // 折叠时序：开始流式 → 自动展开；本轮结束（live 变 false）→ 自动折叠为摘要行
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

// ============ 历史提案卡（会话消息重建，只读） ============
// 已确认/拒绝/过期的提案不落盘；历史回看从 assistant.toolCalls 的 propose_* 重建只读行
// （DESIGN.md `proposal-card` 历史形态 / 30-agent-loop §2）：只有类型与参数摘要，
// 无状态、无按钮、不做名称解析（id 不换名称，也不额外拼名称）。live 组卡按 toolCallId 去重。

/** 历史提案行数据（由 toolCalls 归一后的 propose_* 调用） */
export interface HistoricalProposalCall {
  /** 工具调用 id（与 live 组卡的 `ProposalCard.toolCallId` 同源，用于去重） */
  id?: string;
  /** 提案工具名（`propose_*`） */
  tool: string;
  args?: unknown;
}

/** 历史提案行（导出供 SSR 测试直出折叠/展开两态；无状态、无按钮、不发 resolveNames） */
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
  // names 恒传 null：历史卡不发 names/resolve（id 不做名称解析，见 DESIGN.md `proposal-card`）
  const lines = useMemo(
    () => summarizePreview(call.tool, { args: call.args }, null),
    [call.tool, call.args],
  );
  // summarizePreview 的 lead 行可能与 label 相同（如「删除实体」）；重复行没有信息量，
  // 去掉后若没有剩余行，展开态回退原始 JSON，保证 id 原样可见（DESIGN.md `proposal-card`）。
  const summaryLines = useMemo(() => {
    if (lines === null) return null;
    // 有的工具 lead 与 label 不完全相同（如「重排时间点」vs「重排时间轴时间点」）；
    // 单行且没有「：」分隔值时视为纯动词短语，回退原始 JSON。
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

/**
 * 历史提案卡：一条 assistant 消息内的全部 `propose_*` 调用合成一张只读卡（单条也同形态）。
 * 头部 = 灯泡 + `历史提案 · N 条（只读）`；无确认/拒绝、无状态文案（DESIGN.md `proposal-card`）。
 * 导出供 SSR 渲染测试直出折叠/展开两态（打开集合是 client state，SSR 只能看到折叠态）。
 */
export function HistoricalProposalCard({ calls }: { calls: HistoricalProposalCall[] }) {
  const [expandedRows, setExpandedRows] = useState<ReadonlySet<string>>(() => new Set());
  if (calls.length === 0) return null;
  // 整串在 JS 里拼：SSR 相邻表达式之间会插注释节点，测试断言拼接文案会失败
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
          // 用调用 id 作展开键：live 行被过滤后数组下标会位移，按 index 会让展开态串行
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

/** 历史提案调用筛选：`propose_*` 且未被 live 组卡按 toolCallId 命中（不按消息位置猜测） */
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

// ============ 消息条目：user 气泡 / assistant 无气泡排版 + 思维链 + 工具调用链 ============

/** 正文 markdown 的流式口径（DESIGN.md `chat-message-stream`）：只开 `hasNextChunk`（「还有后续」，流结束才一次性定稿）
 * 与「未闭合语法按已写完显示」。**不用 `streaming={true}` 布尔预设**——它同时打开 `incremental` 和 `typewriter`：
 * typewriter 与 delta 逐段到达叠加成双动画；`incremental` 只在顶格标题处切段，散文正文没有切分点。
 * 对象提到模块级：每帧新建字面量会破坏 x-markdown 的 props 引用稳定性（内置 memo 失效）。 */
const MARKDOWN_STREAMING = { hasNextChunk: true, incompleteMarkdown: "complete" } as const;
const MARKDOWN_DONE = { hasNextChunk: false, incompleteMarkdown: "complete" } as const;

/** 旁支弹层内容（纯展示，导出供 SSR 走查）：按服务端顺序列出其它提问版本。
 * 每行 = 提问首行 / 该版本末条回答预览 / 时间；选中只回调叶子 id（预览请求由 store 接管）。 */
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

/** 历史 tool 消息按 toolCallId 挂到 assistant.toolCalls 行（成对；孤儿半对不渲染；导出供渲染走查测试）
 *
 * 工具行的结果/状态有**两个来源**（同一条消息两种时期）：
 * - 运行态 `liveTools`（本轮 streamTools：`tool_execution_*` 事件，未落库）；
 * - 历史 `toolResults`（`role === "tool"` 消息成对重组，重载后才有）。
 * 运行态优先（本轮无 tool 消息，落库后 liveTools 已清空）。
 *
 * 消息内顺序 = 思考 → 工具行 → 正文 → 动作条（有正文时）→ 历史提案卡；历史卡从本消息 `propose_*` 调用重建，
 * `liveProposalToolCallIds` 命中的调用已由 live 组卡承载，不再重复渲染。 */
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
  /** 本条还在流式生成（只有尾条可能为真）：决定正文 markdown 的 `hasNextChunk` */
  streaming?: boolean;
  /** 最后一条 assistant + 非流式：动作条里给「重新生成」（正文为空的中止轮也要能重生成） */
  canRegenerate?: boolean;
  onRegenerate?: () => void;
  /** 最后一条 user + 非流式：气泡下缘给「编辑」（就地编辑后重发） */
  canEdit?: boolean;
  onEditSubmit?: (text: string) => void;
  /** 本条 user 的其它提问版本（有旁支才给；入口固定在 user 气泡） */
  branchPoint?: ChatBranchPoint;
  /** 生成中 / 历史加载中：旁支入口置灰（预览会替换消息列表，不能与流式补丁并发） */
  branchDisabled?: boolean;
  /** 选中一条旁支 → 只读预览（store.openBranchPreview）；`continuable` 来自服务端判定，决定提示条「继续」是否可用 */
  onPreviewBranch?: (leafId: string, continuable: boolean) => void;
}) {
  const { token } = theme.useToken();
  // 工具行展开态：每条调用一个 key（收进 ThoughtChain 的 items 后，展开态只能由本组件持有）
  const [openKeys, setOpenKeys] = useState<ReadonlySet<string>>(() => new Set());
  // user 气泡就地编辑态（Bubble.editable 受控；确认 = 截断该轮重发）
  const [editing, setEditing] = useState(false);
  const toggleTool = (key: string): void =>
    setOpenKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  if (message.role === "user") {
    // user 气泡：右对齐（Bubble placement=end）；底色 = DESIGN.md `chat-bubble-user` 的
    // {colors.surface-muted}（= colorFillTertiary）。⚠ 不用 colorPrimaryBg：主色 seed 是深墨
    // #37352f，antd 派生的 colorPrimaryBg 实测为 #787771（中灰）——灰底压墨字对比度 ~1.9:1，不可读；
    // design-discipline.test.ts 有 primary-bg-token 守卫拦这个坑），字色随双算法切换。
    const content = message.content ?? "";
    return (
      <div className="flex flex-col items-end gap-1">
        <Bubble
          placement="end"
          content={content}
          // 就地编辑（DESIGN.md `chat-message-actions`）：antd X 自带确定 / 取消，不新增弹窗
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
  if (message.role === "tool") return null; // tool 消息仅在所属 assistant 调用行内渲染
  // assistant：x-markdown 流式正文（已完成消息 content 引用稳定，React.memo 不重渲；
  // 流式尾条由 x-markdown 的渲染期缓存承接，口径 = 上面两个 MARKDOWN_* 常量）
  const toolCalls = Array.isArray(message.toolCalls) ? message.toolCalls : [];
  const proposalCalls = historicalProposalCalls(toolCalls, liveProposalToolCallIds);
  const content = message.content ?? "";
  const liveThinking = message.thinkingText;
  const historyThinking = message.thinking ?? [];
  return (
    <div className="space-y-1.5">
      {/* 思维链：流式轮全量（自动展开/折叠）；历史轮 240 字预览 + 按需拉全文。
          二选一渲染：message_end 后同一消息同时带 thinkingText（本轮累积）与 thinking（服务端预览）——
          两者都渲会出两个「思考过程」块（K6 oracle D1）。 */}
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
      ) : // 空内容（流式占位 / 空消息）：不渲染（流式思考指示器由 MessageList 提供）
      null}
      {/* 正文动作条（DESIGN.md `chat-message-actions`）：复制的是原始 markdown，不是渲染后的可见文本。
          正文为空但可重生成（最后一条 assistant / 中止轮）时动作条仍渲染，只给「重新生成」。 */}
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
      {/* 历史提案卡：正文之后（只读；live 组卡按 toolCallId 去重） */}
      {proposalCalls.length > 0 && <HistoricalProposalCard calls={proposalCalls} />}
    </div>
  );
}

// ============ 提案组卡（一轮全部提案一张卡；S8.2 已接 confirm/reject 真实调用） ============

/** 组卡行状态文案：pending = 待处理；stale 在展开区给全句「数据已变化，此提案已失效」 */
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
      return null; // notFound：store 已移除卡片，理论不可达
  }
}

/**
 * 组卡单行：展开箭头 + 类型中文名 + 摘要首行（truncate）+ 状态 + 行尾逐条确认/拒绝。
 * 点击/回车展开该提案完整预览（展开态由组卡持有，本组件受控）；逐条按钮 stopPropagation，
 * 不触发展开。导出供 SSR 渲染测试直出折叠/展开两态（effect 在 SSR 不跑）。
 */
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
  // 终态与在途（单条 processing / 批量进行中）：逐条按钮禁用
  const busy =
    proposal.status !== "pending" || proposal.processing === true || proposalBatchRunning;

  // 收集 preview 中 args/changes 的 id 候选 → names/resolve 批量解析（名称渲染）
  const [names, setNames] = useState<ResolvedNames | null>(null);
  const [resolveFailed, setResolveFailed] = useState(false);
  useEffect(() => {
    const preview = proposal.preview;
    if (typeof preview !== "object" || preview === null) return; // 字符串/无 preview 无需解析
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
    if (candidates.length === 0) return; // 无候选不发请求（changes 字符串已含名称）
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

  // 摘要行：预览数据人类可读；未知形态/解析失败 → 原始 JSON 兜底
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
          // 行内按钮的 Enter/Space 只触发按钮，不冒泡展开整行（原生 button 语义）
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

/**
 * 提案组卡：一轮全部提案合成一张（单条也同形态，`MessageList` 只在有提案时渲染）。
 * 头部 = 灯泡 + `本轮提案 · N 条（M 待处理）` + 「全部确认 / 全部拒绝」（仅 M > 0 且
 * 批量未在途时可用）；批量走 store 串行复用单条路径（无服务端批量端点）。
 */
export function ProposalCardView({ proposals }: { proposals: ProposalCard[] }) {
  const confirmAllProposals = useChatStore((s) => s.confirmAllProposals);
  const rejectAllProposals = useChatStore((s) => s.rejectAllProposals);
  const proposalBatchRunning = useChatStore((s) => s.proposalBatchRunning);
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(() => new Set());
  const pendingCount = proposals.filter(isProposalActionable).length;
  // 整串在 JS 里拼：SSR 相邻表达式之间会插注释节点，测试断言拼接文案会失败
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

// ============ focus 小条：输入区上方「正在讨论：…」（可关闭） ============

function FocusBar() {
  const focusContext = useChatStore((s) => s.focusContext);
  const clearFocusContext = useChatStore((s) => s.clearFocusContext);
  const outline = useProjectStore((s) => s.outline);
  const config = useProjectStore((s) => s.config);
  /** 名称解析结果：undefined = 解析中（只显类型名）/ string = 命中 / null = 失败（退 id） */
  const [resolvedName, setResolvedName] = useState<string | null | undefined>(undefined);
  /** 推演形态的标记数：项目**可见**标记数（shared 派生，与门控/服务端注入同口径）；
   * 大纲或配置未加载 → undefined（文案省略数字）。非推演形态不参与（focusLabel 不看该值） */
  const deductionCount = useMemo(
    () =>
      outline === null || config === null
        ? undefined
        : buildDeductionMarks(outline, config.deductionNodes).length,
    [outline, config],
  );
  // 推演形态无 targetId（只发布尔标记）⇒ 下面对 names/resolve 的解析自然跳过（不请求、不闪 id）
  const targetId = focusContext?.focus_entity_id ?? focusContext?.focus_node_id ?? null;

  // 焦点变化 → names/resolve 批量解析（单个 id；失败静默退 id 显示，不阻塞小条）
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
          e.preventDefault(); // 受控：不自动移除，由 store 清空驱动重渲
          clearFocusContext();
        }}
        style={{ marginInlineEnd: 0 }}
      >
        正在讨论：{focusLabel(focusContext, resolvedName, deductionCount)}
      </Tag>
    </div>
  );
}

// ============ 分支预览提示条 / 继续 chip ============

/** 预览提示条（纯展示，导出供 SSR 走查）：只读预览不改变活动分支；继续 = 保留投影并解锁 composer */
export function BranchPreviewBannerView({
  continuing,
  continuable,
  busy,
  onClose,
  onContinue,
}: {
  continuing: boolean;
  /** 该分支末端能否继续（toolResult / 未完成 toolCall → false；预览仍可看） */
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

/** 分支预览提示条（store 连接层）：预览态才渲染；「回到当前对话」重拉活动分支 */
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

/** 「将从旧分支继续」chip（纯展示，导出供 SSR 走查）：关闭 = 重拉活动分支 */
export function BranchContinueChip({ onClose }: { onClose: () => void }) {
  return (
    <div className="flex shrink-0 items-center gap-1 px-1 pb-1.5">
      <Tag
        closable
        onClose={(e) => {
          e.preventDefault(); // 受控：不自动移除，由 store 重拉活动分支驱动
          onClose();
        }}
        style={{ marginInlineEnd: 0 }}
      >
        将从旧分支继续
      </Tag>
    </div>
  );
}

// ============ 底部区：focus 小条 + 输入区 ============

/**
 * 底部区（focus 小条 + 输入区）：导出供 SSR 走查（zustand 的 getServerSnapshot 恒为初始态，
 * store 里的当前会话在 SSR 看不到）。
 */
export function ComposerArea() {
  return (
    <>
      <FocusBar />
      <InputArea />
    </>
  );
}

// ============ 输入区：x Sender（Enter 发送 / Shift+Enter 换行，IME 安全内建） ============
// textarea 自研发送逻辑退役；loading = streaming 思考态。
// 行为修订注记：原实现 streaming 期间禁用输入框；x Sender 无 disabled 透传，改为
// streaming 仅禁发送（loading），允许预输入下一条消息（主流聊天产品同款，无红线约束）。

/** Sender 动作区的后缀（纯函数，导出供 SSR 走查）：流式时把默认动作节点换成带可访问名的停止按钮。
 * `components.LoadingButton` 由 x 注入（action 固定 onCancel，经 Sender 的 onCancel 触达 stopStreaming）。 */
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
  // 预览态只读：未选「从这条分支继续」时 composer 禁用；继续后保留投影、允许输入
  const previewLocked = previewLeafId !== null && continuingFromLeafId === null;
  const senderRef = useRef<ComponentRef<typeof Sender> | null>(null);
  // 中栏右下「问 AI」悬浮按钮点击触发聚焦（SenderRef.inputElement = 原生 textarea）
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
          setText(""); // 乐观追加后清空输入（失败由错误条承接，文本可重输）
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
        // 停止按钮 = `loading` 态的 x `LoadingButton`（action 固定 onCancel、未传时是空转的死按钮）：
        // 客户端 abort ⇒ 服务端走断连取消链路（DESIGN.md `chat-stop` / api 80「取消语义」）
        onCancel={() => stopStreaming()}
        suffix={(ori, { components }) => renderSenderSuffix(ori, components, streaming)}
      />
      {/* 配置行：输入框下方（模型在左端、思考强度在右端）；状态栏另起一行（只读观测层） */}
      <ComposerConfigRow />
      <SessionStatusBar />
    </div>
  );
}

// ============ 消息流：历史消息（含运行态工具行，见 MessageItem）+ 提案卡 ============

/** 贴底阈值（px）：内容增长只在此距离内跟随（口径见 DESIGN.md `chat-message-stream`） */
export const STICK_BOTTOM_THRESHOLD_PX = 32;

/** 是否贴底（距底 ≤ 阈值；内容未溢出时 `scrollHeight - clientHeight = scrollTop` ⇒ 恒为贴底） */
export function isNearBottom(el: {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
}): boolean {
  return el.scrollHeight - el.scrollTop - el.clientHeight <= STICK_BOTTOM_THRESHOLD_PX;
}

/** 状态提示行（上下文压缩 / 自动重试 / 主动停止）：caption 字色，不占视觉重心。
 *  **不接受流式标记**：主动停止后已回到非流式态，提示仍要显示（否则点完停止没有任何反馈）；
 *  清空由 agent_end / sendMessage 负责，旧提示不得跨轮残留。导出供 SSR 走查（本仓无 jsdom）。 */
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
  /** 是否跟随底部（流式期间每帧强拉到底会把正在上读的用户拽回 = 页面抖动，故仅在贴底时跟随） */
  const stickRef = useRef(true);
  const prevStreamingRef = useRef(streaming);
  const prevLoadingRef = useRef(messagesLoading);

  /** 最后一条 assistant 的下标（「重新生成」的唯一落点；正文为空的中止轮也算） */
  const lastAssistantIndex = useMemo(() => {
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      if (messages[index]?.role === "assistant") return index;
    }
    return -1;
  }, [messages]);

  /** 最后一条 user 的下标（「编辑」的唯一落点） */
  const lastUserIndex = useMemo(() => {
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      if (messages[index]?.role === "user") return index;
    }
    return -1;
  }, [messages]);

  // 历史 tool 消息按 toolCallId 索引（成对：assistant.toolCalls ↔ tool.tool_call_id）
  const toolResults = useMemo(() => {
    const map = new Map<string, ChatMessageView>();
    for (const m of messages) {
      if (m.role === "tool" && m.toolCallId) map.set(m.toolCallId, m);
    }
    return map;
  }, [messages]);

  // 本轮运行态工具记录按 id 索引（结果/状态来源之一；渲染位置在消息内，见 MessageItem）
  const liveTools = useMemo(() => new Map(streamTools.map((t) => [t.id, t])), [streamTools]);

  // 分支点按当前视图消息 id 索引（store 已把乐观 user 气泡的展示身份对齐进来）
  const branchPointByMessageId = useMemo(
    () => new Map(branchPoints.map((point) => [point.messageId, point])),
    [branchPoints],
  );

  // live 提案对应的工具调用 id：历史卡按此去重（同一轮 live 行与历史行不重复；不按消息位置猜测）
  const liveProposalToolCallIds = useMemo(() => {
    const ids = new Set<string>();
    for (const proposal of proposals) {
      if (proposal.toolCallId !== undefined) ids.add(proposal.toolCallId);
    }
    return ids;
  }, [proposals]);

  // 强制恢复跟随：新发一轮 / 历史加载开始（切会话）——上滚脱离的状态不延续到新语境
  // （注意声明顺序：必须在本组件下方的贴底 effect 之前，同一提交内先复位再滚动）
  useEffect(() => {
    if ((streaming && !prevStreamingRef.current) || (messagesLoading && !prevLoadingRef.current)) {
      stickRef.current = true;
    }
    prevStreamingRef.current = streaming;
    prevLoadingRef.current = messagesLoading;
  }, [streaming, messagesLoading]);

  // 新消息/加载完成自动滚动到底部（messages 引用每次 delta 追加都变 → 流式期间持续跟随，
  // 但**仅在贴底时**——用户上滚即脱离，见 DESIGN.md `chat-message-stream`）
  const tail = messages.length;
  useEffect(() => {
    const el = scrollRef.current;
    if (el && stickRef.current) el.scrollTop = el.scrollHeight;
  }, [tail, messages, messagesLoading, streamTools.length, proposals.length, statusNote]);

  /** 流式思考指示：正在流 & 尾条 assistant 且尚无正文（首段 delta 前/工具等待期） */
  const showThinking =
    streaming &&
    messages.length > 0 &&
    messages[messages.length - 1].role === "assistant" &&
    (messages[messages.length - 1].content ?? "").trim() === "";

  if (disabled) {
    // 无项目打开：右栏禁用（「位置与形态」：灰显 + 「打开项目后可用」）
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 p-4">
        <MessageOutlined className="text-2xl text-muted-foreground/70" />
        <p className="text-sm text-muted-foreground/70">打开项目后可用</p>
      </div>
    );
  }

  if (messagesLoading) {
    // 恢复历史加载态（「状态·加载态」：消息区骨架）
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
      // 滚动事件（含程序性滚动）实时同步跟随意图：贴底 = 跟随，离开底部 = 停止抢滚动条
      onScroll={(e) => {
        stickRef.current = isNearBottom(e.currentTarget);
      }}
      className="min-h-0 flex-1 overflow-y-auto px-3 py-3"
    >
      {empty ? (
        // 空态引导语（「空态」）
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
              // 「重新生成」只挂在最后一条 assistant 上（非流式 / 非历史加载中）
              canRegenerate={
                !streaming &&
                !messagesLoading &&
                !previewing &&
                m.role === "assistant" &&
                index === lastAssistantIndex
              }
              onRegenerate={regenerateLast}
              // 「编辑」只挂在最后一条 user 上（非流式 / 非历史加载 / 非预览态）
              canEdit={
                !streaming && !messagesLoading && !previewing && m.role === "user" && index === lastUserIndex
              }
              onEditSubmit={editLastUser}
              // 旁支入口固定在 user 气泡；生成中 / 历史加载中置灰
              branchPoint={m.role === "user" ? branchPointByMessageId.get(m.id) : undefined}
              branchDisabled={streaming || messagesLoading}
              onPreviewBranch={openBranchPreview}
              // 正文 markdown 的流式标记只对尾条生效（历史消息已是定稿，不需要渲染期缓存）
              streaming={streaming && m.id === messages[messages.length - 1]?.id}
              toolResults={toolResults}
              // 运行态状态只对**尾条**消息生效：工具 id 全局唯一，但状态表是「本轮」的，
              // 下发给历史消息只会在 id 复用时错误改写旧行的 ✓/✗
              liveTools={m.id === messages[messages.length - 1]?.id ? liveTools : undefined}
              // 去重集合与「尾条」无关：live 提案的 toolCallId 在任何消息里都不再渲历史行
              liveProposalToolCallIds={liveProposalToolCallIds}
            />
          ))}
          {showThinking && <Bubble loading content="" />}
          <StatusNote note={statusNote} />
          {/* 运行时工具行**不在此处**：已并入尾条 assistant 消息的 toolCalls（渲染位置 = 消息内
              思考之后、正文之前，与重载后同序，见 DESIGN.md `chat-message-stream`） */}
          {/* live 提案组卡（tool_execution_end 的 result.details 填充；一轮合并一张，瞬态；历史回看由消息内只读卡承载） */}
          {proposals.length > 0 && <ProposalCardView proposals={proposals} />}
        </div>
      )}
    </div>
  );
}

// ============ 面板内部内容：标题行 + 横幅 + 消息流 + focus 小条 + 输入区 ============

function ChatPanelBody({
  onClose,
  reserveShellToggle = false,
}: {
  /** 小屏抽屉关闭（桌面静态栏不传） */
  onClose?: () => void;
  /** 顶行右端让出顶带右纽的 48px 槽位（桌面静态右栏 = true，抽屉不传） */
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

// ============ 外壳：桌面静态右栏（≥1024px） / 小屏抽屉（<1024px） ============
// 整栏收起/展开由外壳 `ShellPanelToggles` 锚定视口顶带右上角（2026-11，坐标不随栏宽 / 收起态位移）：
// 收起态由 `AppShell` 整栏不渲染（0px），本组件无收起按钮，只让顶行右端 48px 槽位（`reserveShellToggle`）。

export function ChatPanel({
  open,
  onClose,
  width,
  reserveShellToggle = false,
}: {
  open: boolean;
  onClose: () => void;
  /** 桌面态像素宽度（flex-basis 覆盖默认 40%）；undefined = 小屏默认百分比布局（抽屉不参与 flex） */
  width?: number;
  /** 顶行右端让出顶带右纽的 48px 槽位（桌面静态右栏 = true） */
  reserveShellToggle?: boolean;
}) {
  const isDesktop = useMediaQuery("(min-width: 1024px)");

  // 桌面（≥1024px）：右栏静态列——F7 起宽度由 AppShell 传入像素（flex-basis 覆盖默认 40%）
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

  // 小屏（<1024px）：fixed 抽屉 + 遮罩；关闭时不渲染
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50">
      {/* 遮罩：点击关闭 */}
      <div className="absolute inset-0 animate-in bg-foreground/40 fade-in" onClick={onClose} />
      {/* 抽屉：右侧滑入 */}
      <div className="absolute inset-y-0 right-0 w-[85vw] max-w-md animate-in border-l border-border bg-background shadow-xl duration-300 slide-in-from-right">
        <ChatPanelBody onClose={onClose} />
      </div>
    </div>
  );
}
