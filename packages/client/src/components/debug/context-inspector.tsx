import { useCallback, useEffect, useRef, useState } from "react";
import type {
  ContextReport,
  ContextSessionsRes,
  ContextTextKind,
} from "@whispering233/ai-editor-shared";
import { ApiError, getContextReport, getContextSessions, getContextText } from "../../lib/api";
import { copyText } from "../../lib/clipboard";
import {
  emptyContextSessions,
  firstContextSessionKey,
  splitContextSessionKey,
} from "../../lib/context-report";
import { useUiStore } from "../../stores/ui";
import { ContextInspectorView, type GroupKey, type RowRequest, type RowTextState } from "./context-report-view";

function messageOf(err: unknown, fallback: string): string {
  return err instanceof ApiError ? err.message : fallback;
}

export function ContextInspector() {
  const showToast = useUiStore((s) => s.showToast);
  const [sessions, setSessions] = useState<ContextSessionsRes | null>(null);
  const [sessionsError, setSessionsError] = useState<string | null>(null);
  const [noProject, setNoProject] = useState(false);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [report, setReport] = useState<ContextReport | null>(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);
  const [openGroups, setOpenGroups] = useState<Partial<Record<GroupKey, boolean>>>({});
  const [rows, setRows] = useState<Record<string, RowTextState>>({});
  const selectedRef = useRef<string | null>(null);

  const loadReport = useCallback(async (key: string): Promise<void> => {
    const target = splitContextSessionKey(key);
    if (target === null) return;
    setReportLoading(true);
    setReportError(null);
    setRows({});
    try {
      setReport(await getContextReport(target.type, target.id));
    } catch (err) {
      setReport(null);
      setReportError(messageOf(err, "读取会话上下文失败，请重试"));
    } finally {
      setReportLoading(false);
    }
  }, []);

  const loadSessions = useCallback(
    async (keepSelection: boolean): Promise<void> => {
      setSessionsError(null);
      try {
        const res = await getContextSessions();
        setNoProject(false);
        setSessions(res);
        const fallback = firstContextSessionKey(res);
        const next = keepSelection && selectedRef.current !== null ? selectedRef.current : fallback;
        selectedRef.current = next;
        setSelectedKey(next);
        if (next !== null) void loadReport(next);
        else setReport(null);
      } catch (err) {
        if (err instanceof ApiError && (err.code as string) === "NO_PROJECT_OPEN") {
          setNoProject(true);
          setSessions(emptyContextSessions());
          selectedRef.current = null;
          setSelectedKey(null);
          setReport(null);
          return;
        }
        setSessionsError(messageOf(err, "读取会话清单失败，请重试"));
      }
    },
    [loadReport],
  );

  useEffect(() => {
    void loadSessions(false);
  }, [loadSessions]);

  const onSelect = useCallback(
    (key: string) => {
      selectedRef.current = key;
      setSelectedKey(key);
      void loadReport(key);
    },
    [loadReport],
  );

  const onRefresh = useCallback(() => {
    void loadSessions(true);
  }, [loadSessions]);

  const onToggleGroup = useCallback((group: GroupKey) => {
    setOpenGroups((current) => ({ ...current, [group]: current[group] !== true }));
  }, []);

  const onToggleRow = useCallback(
    (request: RowRequest) => {
      if (rows[request.rowKey]?.text !== undefined) {
        setRows((current) => {
          const next = { ...current };
          delete next[request.rowKey];
          return next;
        });
        return;
      }
      const target = selectedKey === null ? null : splitContextSessionKey(selectedKey);
      if (target === null) return;
      setRows((current) => ({ ...current, [request.rowKey]: { loading: true } }));
      const kind: ContextTextKind = request.kind;
      void getContextText(target.type, target.id, {
        kind,
        ...(request.name === undefined ? {} : { name: request.name }),
        ...(request.key === undefined ? {} : { key: request.key }),
      })
        .then((res) => {
          setRows((current) => ({
            ...current,
            [request.rowKey]: { text: res.text, chars: res.chars, truncated: res.truncated },
          }));
        })
        .catch((err: unknown) => {
          setRows((current) => ({
            ...current,
            [request.rowKey]: { error: messageOf(err, "读取全文失败") },
          }));
        });
    },
    [rows, selectedKey],
  );

  const onCopy = useCallback(
    (text: string) => {
      void copyText(text).then((ok) => {
        showToast(ok ? "已复制" : "复制失败，请手动选择文本", ok ? "success" : "error");
      });
    },
    [showToast],
  );

  return (
    <ContextInspectorView
      sessions={sessions}
      sessionsError={sessionsError}
      noProject={noProject}
      selectedKey={selectedKey}
      report={report}
      reportLoading={reportLoading}
      reportError={reportError}
      openGroups={openGroups}
      rows={rows}
      onSelect={onSelect}
      onRefresh={onRefresh}
      onToggleGroup={onToggleGroup}
      onToggleRow={onToggleRow}
      onCopy={onCopy}
    />
  );
}
