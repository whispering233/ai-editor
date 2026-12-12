import { useEffect, useMemo, useRef, useState } from "react";
import type { PracticeSampleSummary } from "@whispering233/ai-editor-shared";
import { formatRelativeTime, resolveAuthor } from "@whispering233/ai-editor-shared";
import { Button, Skeleton, Typography } from "antd";
import { PlusOutlined } from "@ant-design/icons";
import { ErrorBanner } from "@/components/ui/error-banner";
import { ApiError, getPracticeSamples } from "../lib/api";
import { practiceSampleGroups, practiceSampleStatus, type PracticeSampleGroup } from "../lib/practice";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { TypeChip } from "@/components/ui/tag-chip";
import { CreateSampleDialog } from "@/components/practice/create-sample-dialog";
import { useDataRefresh } from "../hooks/use-data-refresh";
import { useProjectStore } from "../stores/project";

export interface PracticeSampleRowProps {
  sample: PracticeSampleSummary;
}

export function PracticeSampleRow({ sample }: PracticeSampleRowProps) {
  const label = sample.excerptLabel.trim();
  return (
    <a
      href={`#/practice/${sample.id}`}
      className="flex items-center gap-3 border-b border-border/50 py-2 transition-colors last:border-b-0 hover:bg-muted"
    >
      <span
        className="min-w-0 flex-1 truncate text-sm text-foreground"
        title={label === "" ? undefined : label}
      >
        {label}
      </span>
      <TypeChip className="shrink-0">{practiceSampleStatus(sample)}</TypeChip>
      <span className="shrink-0 text-xs text-muted-foreground">
        {formatRelativeTime(sample.updatedAt)}
      </span>
    </a>
  );
}

export interface PracticeWorkGroupProps {
  group: PracticeSampleGroup;
  onCreateSample: (workId: string | null) => void;
  disabled: boolean;
}

export function PracticeWorkGroup({ group, onCreateSample, disabled }: PracticeWorkGroupProps) {
  return (
    <section>
      <div className="flex items-center gap-3">
        <Typography.Title level={5} className="min-w-0 truncate">
          {group.name}
        </Typography.Title>
        <Typography.Text type="secondary" className="shrink-0">
          {group.samples.length} 篇范文
        </Typography.Text>
        <span className="ml-auto flex shrink-0 items-center gap-2">
          <Button
            size="small"
            icon={<PlusOutlined />}
            disabled={disabled}
            onClick={() => onCreateSample(group.workId)}
          >
            新建样本
          </Button>
        </span>
      </div>

      <div className="mt-2">
        {group.samples.map((sample) => (
          <PracticeSampleRow key={sample.id} sample={sample} />
        ))}
      </div>
    </section>
  );
}

export interface PracticeListProps {
  groups: PracticeSampleGroup[] | null;
  onCreateSample: (workId: string | null) => void;
  disabled: boolean;
}

export function PracticeList({ groups, onCreateSample, disabled }: PracticeListProps) {
  if (groups === null) return <Skeleton active title={false} paragraph={{ rows: 3 }} />;
  if (groups.length === 0) {
    return (
      <EmptyState padding="sm">还没有范文——点「新建样本」导入或粘贴一段</EmptyState>
    );
  }
  return (
    <div className="flex flex-col gap-6">
      {groups.map((group) => (
        <PracticeWorkGroup
          key={group.workId ?? "other"}
          group={group}
          onCreateSample={onCreateSample}
          disabled={disabled}
        />
      ))}
    </div>
  );
}

export default function Practice() {
  const authorId = useProjectStore((s) => s.config?.authorId ?? null);
  const [samples, setSamples] = useState<PracticeSampleSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const loadedOnceRef = useRef(false);
  const [sampleDialog, setSampleDialog] = useState<{ workId: string | null } | null>(null);

  useDataRefresh(() => setReloadTick((t) => t + 1));

  const author = resolveAuthor(authorId);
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

  const disabled = author === null;

  return (
    <section className="flex h-full min-h-0 flex-col">
      <PageHeader
        title="文风练习"
        controls={
          <span className="ml-auto flex items-center gap-2">
            <Button
              type="primary"
              icon={<PlusOutlined />}
              disabled={disabled}
              onClick={() => setSampleDialog({ workId: null })}
            >
              新建样本
            </Button>
          </span>
        }
      />

      {error !== null && (
        <ErrorBanner
          className="mb-2"
          message={error}
          onRetry={reload}
        />
      )}

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <PracticeList
          groups={groups}
          onCreateSample={(workId) => setSampleDialog({ workId })}
          disabled={disabled}
        />
      </div>

      {sampleDialog !== null && (
        <CreateSampleDialog
          author={author}
          defaultWorkId={sampleDialog.workId}
          onOpenChange={(open) => {
            if (!open) setSampleDialog(null);
          }}
          onCreated={reload}
        />
      )}
    </section>
  );
}