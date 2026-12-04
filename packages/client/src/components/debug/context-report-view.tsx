// 调试页「会话上下文」卡的纯展示层（契约 = docs/ui/DESIGN.md `context-inspector`）
//
// 分层同 `prompt-override-card`：本文件只吃现成状态（SSR 走查用——仓内无 jsdom），
// 请求 / 选择 / 全文按需拉取全在容器 `ContextInspector`。
//
// 三条展示红线（都来自设计文档）：
// 1. 折叠头是我们自己的 `<button aria-expanded>`——不用 antd `Collapse`（它的头是 `div onClick`，无键盘语义）；
// 2. 组头写「占三层字符 N%」而不是「占比」：后者会被读成上下文窗口占用，而本页**不给占用百分比**；
// 3. 全文在行内展开（`Dialog` 最大档 672px 读不下单行 JSON 参数 schema），块本身 = `TextBlock`
//    （行号 / 换行 / 复制）；工具与轮次的 JSON 美化是**展示投影**，字数恒取报告里的测量值。
import { Button, Select, Typography } from "antd";
import { ReloadOutlined } from "@ant-design/icons";
import type {
  ContextReport,
  ContextSessionsRes,
  ContextSessionType,
  ContextTextKind,
} from "@whispering233/ai-editor-shared";
import { CONTEXT_SESSION_TYPE_LABELS, CONTEXT_SESSION_TYPES } from "@whispering233/ai-editor-shared";
import {
  formatChars,
  layerPercentOf,
  layerShares,
  prettyContextText,
  sessionLabel,
  sortToolsByChars,
} from "../../lib/context-report";
import { SectionCard } from "../ui/section-card";
import { EmptyState } from "../ui/empty-state";
import { ErrorBanner } from "../ui/error-banner";
import { SkeletonBlock } from "../ui/skeleton-block";
import { TextBlock } from "../ui/text-block";

/** 三个折叠组 */
export type GroupKey = "system" | "tools" | "messages";

/** 行内全文的状态（容器按需拉取后回填） */
export interface RowTextState {
  loading?: boolean;
  error?: string | null;
  text?: string;
  chars?: number;
  truncated?: boolean;
}

/** 一行全文的请求（`rowKey` 是缓存键，`kind/name/key` 是服务端参数） */
export interface RowRequest {
  rowKey: string;
  kind: ContextTextKind;
  name?: string;
  key?: string;
}

export interface ContextInspectorViewProps {
  /** 清单（null = 还没拉到） */
  sessions: ContextSessionsRes | null;
  sessionsError: string | null;
  /** 未打开项目（端点 409 NO_PROJECT_OPEN）：走空态，不是错误 */
  noProject: boolean;
  /** `type:id`（与清单项 value 同形） */
  selectedKey: string | null;
  report: ContextReport | null;
  reportLoading: boolean;
  reportError: string | null;
  openGroups: Partial<Record<GroupKey, boolean>>;
  rows: Record<string, RowTextState>;
  onSelect: (key: string) => void;
  onRefresh: () => void;
  onToggleGroup: (group: GroupKey) => void;
  onToggleRow: (request: RowRequest) => void;
  onCopy: (text: string) => void;
}

const GROUP_LABELS: Record<GroupKey, string> = {
  system: "系统提示",
  tools: "工具声明",
  messages: "历史消息",
};

function Caption({ children }: { children: React.ReactNode }) {
  return <Typography.Text type="secondary" className="text-xs">{children}</Typography.Text>;
}

/** 折叠组头：自绘 button（键盘可达），右侧是调用方算好的元信息串 */
function GroupHeader(props: {
  label: string;
  /** 右侧元信息（「N 项 · X 字 · 占三层字符 N%」；读不到时由调用方换成如实文案） */
  meta: string;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      aria-expanded={props.open}
      onClick={props.onToggle}
      className="flex w-full items-center justify-between gap-2 rounded-md py-1.5 text-left hover:bg-muted/60"
    >
      <span className="text-sm font-medium">{props.label}</span>
      <span className="text-xs tabular-nums text-muted-foreground">{props.meta}</span>
    </button>
  );
}

/** 一行明细：名称 + 字数 + 预览 + 「查看全文」；全文在行下方就地展开 */
function DetailRow(props: {
  label: string;
  chars: number;
  /** 占本层百分比（分母 = 各自那一层；组间不可相加、组内不求和） */
  percent: number;
  preview: string;
  rowKey: string;
  request: Omit<RowRequest, "rowKey">;
  rows: Record<string, RowTextState>;
  onToggleRow: (request: RowRequest) => void;
  onCopy: (text: string) => void;
  mono?: boolean;
}) {
  const state = props.rows[props.rowKey];
  const open = state !== undefined && state.text !== undefined;
  return (
    <div className="border-b border-border/50 py-1.5 last:border-0">
      <div className="flex items-center gap-2">
        <span className={props.mono === true ? "font-mono text-xs" : "text-xs"}>{props.label}</span>
        <span className="text-xs tabular-nums text-muted-foreground">{formatChars(props.chars)} 字</span>
        <span className="text-xs tabular-nums text-muted-foreground/80">占本层 {props.percent}%</span>
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground/80">{props.preview}</span>
        <Button
          size="small"
          type="text"
          onClick={() => props.onToggleRow({ rowKey: props.rowKey, ...props.request })}
        >
          {open ? "收起" : "查看全文"}
        </Button>
      </div>
      {state?.loading === true && <Caption>读取中…</Caption>}
      {state?.error != null && <Caption>读取失败：{state.error}</Caption>}
      {state?.text !== undefined && (
        <div className="mt-1">
          {/* 美化只在展示层：服务端 `text` 与 `chars` 口径都不变（见 20-context.md §2.2） */}
          <TextBlock
            // 截断过的文本不美化（可能正好切在合法 JSON 边界），原样展示
            text={state.truncated === true ? state.text : prettyContextText(props.request.kind, state.text)}
            label={`${props.label} 全文`}
            onCopy={props.onCopy}
          />
          {state.truncated === true && <Caption>已截断（原文 {formatChars(state.chars ?? 0)} 字）</Caption>}
        </div>
      )}
    </div>
  );
}

/** 会话上下文卡（纯展示） */
export function ContextInspectorView(props: ContextInspectorViewProps) {
  const { sessions, report } = props;
  const options = (sessions === null ? [] : CONTEXT_SESSION_TYPES).map((type: ContextSessionType) => ({
    label: CONTEXT_SESSION_TYPE_LABELS[type],
    options: (sessions?.[type] ?? []).map((item) => ({
      value: `${type}:${item.id}`,
      label: sessionLabel(type, item),
    })),
  }));
  const empty = sessions !== null && CONTEXT_SESSION_TYPES.every((type) => (sessions[type] ?? []).length === 0);
  const shares = report === null ? [] : layerShares(report);

  return (
    <SectionCard
      title="会话上下文"
      action={<Button size="small" icon={<ReloadOutlined />} aria-label="刷新" onClick={props.onRefresh} />}
    >
      <div className="flex flex-col gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <div className="min-w-0 flex-1">
            <Select
              className="w-full"
              aria-label="选择会话"
              placeholder="选择一条会话"
              value={props.selectedKey ?? undefined}
              options={options}
              onChange={props.onSelect}
              notFoundContent="暂无会话"
            />
          </div>
        </div>

        {props.noProject && <EmptyState padding="sm">先打开一本书，再查看会话上下文。</EmptyState>}
        {props.sessionsError !== null && <ErrorBanner message={props.sessionsError} onRetry={props.onRefresh} />}
        {sessions === null && props.sessionsError === null && <SkeletonBlock rows={2} />}
        {empty && <EmptyState padding="sm">还没有会话。发起一次对话后，这里会列出它的上下文组成。</EmptyState>}

        {props.reportError !== null && <ErrorBanner message={props.reportError} onRetry={props.onRefresh} />}
        {props.reportLoading && <SkeletonBlock rows={3} />}

        {report !== null && !props.reportLoading && (
          <>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <Typography.Text className="text-xs">
                {report.session.name ?? report.session.id}
              </Typography.Text>
              <Caption>
                {CONTEXT_SESSION_TYPE_LABELS[report.session.type]}
                {report.session.model === null ? "" : ` · ${report.session.model}`}
                {` · ${formatChars(report.totals.messages)} 条消息`}
              </Caption>
              {report.lastRequest !== undefined && (
                <Caption>
                  最近一次请求 {formatChars(report.lastRequest.tokens)} tokens
                  {report.lastRequest.trailingMessages > 0
                    ? `（其后又有 ${report.lastRequest.trailingMessages} 条消息）`
                    : ""}
                </Caption>
              )}
            </div>

            {report.compactions.length > 0 && (
              <Caption>
                已压缩 {report.compactions.length} 次 · 最近一次压缩前{" "}
                {formatChars(report.compactions[report.compactions.length - 1]!.tokensBefore)} tokens
              </Caption>
            )}

            <div className="flex h-2 overflow-hidden rounded-full" role="img" aria-label="三层字符占比">
              <div className="bg-primary" style={{ width: `${shares[0]!.percent}%` }} />
              <div className="bg-primary/60" style={{ width: `${shares[1]!.percent}%` }} />
              <div className="bg-primary/30" style={{ width: `${shares[2]!.percent}%` }} />
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {shares.map((share) => (
                <Caption key={share.key}>
                  {share.label} {formatChars(share.chars)} 字（{share.percent}%）
                </Caption>
              ))}
            </div>

            {/* 系统提示 */}
            <div>
              <GroupHeader
                label={GROUP_LABELS.system}
                // 读不到 ≠ 空：没有系统提示快照时不展示「0 段 · 0 字」（会被读成「提示词是空的」）
                meta={
                  report.system.available
                    ? `${report.system.sections.length} 段 · ${formatChars(report.system.chars)} 字 · 占三层字符 ${shares[0]!.percent}%`
                    : "读取不到（旧格式压缩）"
                }
                open={props.openGroups.system === true}
                onToggle={() => props.onToggleGroup("system")}
              />
              {props.openGroups.system === true &&
                (report.system.available ? (
                  <div className="pl-2">
                    {report.system.sections.map((section) => (
                      <DetailRow
                        key={section.name}
                        label={section.label}
                        chars={section.chars}
                        percent={layerPercentOf(section.chars, report.system.chars)}
                        preview={section.preview}
                        rowKey={`section:${section.name}`}
                        request={{ kind: "section", name: section.name }}
                        rows={props.rows}
                        onToggleRow={props.onToggleRow}
                        onCopy={props.onCopy}
                      />
                    ))}
                  </div>
                ) : (
                  <Caption>本会话没有系统提示快照（旧格式压缩）。</Caption>
                ))}
            </div>

            {/* 工具声明：先家族汇总，再逐个工具 */}
            <div>
              <GroupHeader
                label={GROUP_LABELS.tools}
                meta={`${report.tools.items.length} 个 · ${formatChars(report.tools.chars)} 字 · 占三层字符 ${shares[1]!.percent}%`}
                open={props.openGroups.tools === true}
                onToggle={() => props.onToggleGroup("tools")}
              />
              {props.openGroups.tools === true && (
                <div className="pl-2">
                  {report.tools.families.map((family) => (
                    <div key={family.family}>
                      <Caption>
                        {family.label} · {family.count} 个 · {formatChars(family.chars)} 字
                      </Caption>
                      {sortToolsByChars(report.tools.items.filter((tool) => tool.family === family.family)).map((tool) => (
                          <DetailRow
                            key={tool.name}
                            label={tool.name}
                            mono
                            chars={tool.chars}
                            percent={layerPercentOf(tool.chars, report.tools.chars)}
                            preview={tool.preview}
                            rowKey={`tool:${tool.name}`}
                            request={{ kind: "tool", name: tool.name }}
                            rows={props.rows}
                            onToggleRow={props.onToggleRow}
                            onCopy={props.onCopy}
                          />
                        ))}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* 历史消息：上下文前缀 + 逐轮 */}
            <div>
              <GroupHeader
                label={GROUP_LABELS.messages}
                meta={`${report.totals.turns} 轮 · ${formatChars(shares[2]!.chars)} 字 · 占三层字符 ${shares[2]!.percent}%`}
                open={props.openGroups.messages === true}
                onToggle={() => props.onToggleGroup("messages")}
              />
              {props.openGroups.messages === true && (
                <div className="pl-2">
                  {report.totals.leading.messages > 0 && (
                    <Caption>
                      上下文前缀（压缩摘要等）· {report.totals.leading.messages} 条 ·{" "}
                      {formatChars(report.totals.leading.chars)} 字
                    </Caption>
                  )}
                  {report.turns.map((turn) => (
                    <DetailRow
                      key={turn.entryId}
                      label={`第 ${turn.index} 轮`}
                      chars={turn.chars}
                      percent={layerPercentOf(turn.chars, shares[2]!.chars)}
                      preview={turn.preview}
                      rowKey={`turn:${turn.entryId}`}
                      request={{ kind: "turn", key: turn.entryId }}
                      rows={props.rows}
                      onToggleRow={props.onToggleRow}
                      onCopy={props.onCopy}
                    />
                  ))}
                  {report.turnsOmitted > 0 && <Caption>另有 {report.turnsOmitted} 轮更早的消息未列出（合计仍含它们）。</Caption>}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </SectionCard>
  );
}
