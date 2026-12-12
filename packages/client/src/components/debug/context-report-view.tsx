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

export type GroupKey = "system" | "tools" | "messages";

export interface RowTextState {
  loading?: boolean;
  error?: string | null;
  text?: string;
  chars?: number;
  truncated?: boolean;
}

export interface RowRequest {
  rowKey: string;
  kind: ContextTextKind;
  name?: string;
  key?: string;
}

export interface ContextInspectorViewProps {
  sessions: ContextSessionsRes | null;
  sessionsError: string | null;
  noProject: boolean;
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

function GroupHeader(props: {
  label: string;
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

function DetailRow(props: {
  label: string;
  chars: number;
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
          <TextBlock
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

            <div>
              <GroupHeader
                label={GROUP_LABELS.system}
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
