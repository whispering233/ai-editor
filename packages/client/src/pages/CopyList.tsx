import { useEffect, useMemo, useRef, useState } from "react";
import {
  type PracticeSampleSummary,
  formatRelativeTime,
  resolveAuthor,
} from "@whispering233/ai-editor-shared";
import { Skeleton, Typography } from "antd";
import { ErrorBanner } from "@/components/ui/error-banner";
import { ApiError, getPracticeSamples } from "../lib/api";
import {
  copyProgressPercent,
  copySampleStatus,
  localDateKey,
  type CopySampleRecord,
  type CopyStoreData,
} from "../lib/copying";
import { getCopyStore } from "../lib/copying-store";
import { practiceSampleGroups, type PracticeSampleGroup } from "../lib/practice";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { TypeChip } from "@/components/ui/tag-chip";
import { CopyProgressBar, CopyStatsBar } from "../components/copying/copy-progress";
import { useDataRefresh } from "../hooks/use-data-refresh";
import { useProjectStore } from "../stores/project";

export interface CopySampleRowProps {
  sample: PracticeSampleSummary;
  workName: string;
  record: CopySampleRecord | undefined;
}

export function CopySampleRow({ sample, workName, record }: CopySampleRowProps) {
  const excerpt = sample.excerptLabel.trim();
  const label = excerpt === "" ? workName : excerpt;
  const status = copySampleStatus(record);
  return (
    <a
      href={`#/copy/${sample.id}`}
      className="flex items-center gap-3 border-b border-border/50 py-2 transition-colors last:border-b-0 hover:bg-muted"
    >
      <span className="min-w-0 flex-1 truncate text-sm text-foreground" title={label}>
        {label}
      </span>
      <TypeChip className="shrink-0">{status}</TypeChip>
      {record === undefined ? (
        <span className="shrink-0 text-xs text-muted-foreground">—</span>
      ) : (
        <span className="flex shrink-0 items-center gap-2">
          <CopyProgressBar
            percent={copyProgressPercent(record.pos, record.total)}
            className="w-16 shrink-0"
          />
          <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
            已抄 {record.pos} / {record.total} 字
          </span>
        </span>
      )}
      {record !== undefined && record.completions > 0 && (
        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
          抄完 {record.completions} 次
        </span>
      )}
      <span className="shrink-0 text-xs text-muted-foreground">
        {formatRelativeTime(sample.updatedAt)}
      </span>
    </a>
  );
}

export interface CopyWorkGroupProps {
  group: PracticeSampleGroup;
  store: CopyStoreData;
}

export function CopyWorkGroup({ group, store }: CopyWorkGroupProps) {
  return (
    <section>
      <div className="flex items-center gap-3">
        <Typography.Title level={5} className="min-w-0 truncate">
          {group.name}
        </Typography.Title>
        <span className="shrink-0 text-xs text-muted-foreground">
          {group.samples.length} 篇范文
        </span>
      </div>
      <div className="mt-2">
        {group.samples.map((sample) => (
          <CopySampleRow
            key={sample.id}
            sample={sample}
            workName={group.name}
            record={store.samples[sample.id]}
          />
        ))}
      </div>
    </section>
  );
}

export interface CopyListBodyProps {
  groups: PracticeSampleGroup[] | null;
  store: CopyStoreData;
  todayKey: string;
}

export function CopyListBody({ groups, store, todayKey }: CopyListBodyProps) {
  return (
    <div className="flex flex-col gap-4">
      <CopyStatsBar store={store} todayKey={todayKey} />
      {groups === null ? (
        <Skeleton active title={false} paragraph={{ rows: 3 }} />
      ) : groups.length === 0 ? (
        <EmptyState
          padding="sm"
          action={
            <a href="#/practice" className="text-link hover:underline">
              去文风练习新建样本
            </a>
          }
        >
          还没有范文样本
        </EmptyState>
      ) : (
        <div className="flex flex-col gap-6">
          {groups.map((group) => (
            <CopyWorkGroup key={group.workId ?? "other"} group={group} store={store} />
          ))}
        </div>
      )}
    </div>
  );
}

export default function CopyList() {
  const config = useProjectStore((s) => s.config);
  const projectId = config?.id ?? null;
  const author = resolveAuthor(config?.authorId ?? null);
  const [samples, setSamples] = useState<PracticeSampleSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const loadedOnceRef = useRef(false);

  useDataRefresh(() => setReloadTick((t) => t + 1));

  const groups = useMemo(
    () => (samples === null ? null : practiceSampleGroups(author, samples)),
    [author, samples],
  );

  useEffect(() => {
    let cancelled = false;
    if (!loadedOnceRef.current) setSamples(null);
    setError(null);
    getPracticeSamples()
      .then((res) => {
        if (cancelled) return;
        loadedOnceRef.current = true;
        setSamples(res.samples);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof ApiError ? e.message : "加载失败，请重试");
      });
    return () => {
      cancelled = true;
    };
  }, [reloadTick]);

  function reload(): void {
    setReloadTick((t) => t + 1);
  }

  const store = getCopyStore(projectId);
  const todayKey = localDateKey(new Date());

  return (
    <section className="flex h-full min-h-0 flex-col">
      <PageHeader title="抄写练习" />
      {error !== null && <ErrorBanner className="mb-2" message={error} onRetry={reload} />}
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <CopyListBody groups={groups} store={store} todayKey={todayKey} />
      </div>
    </section>
  );
}
