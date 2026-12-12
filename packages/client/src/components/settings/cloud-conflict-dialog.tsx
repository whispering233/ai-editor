import { Button } from "antd";
import { resolveWorkspaceKind } from "@whispering233/ai-editor-shared";
import { useCloudStore } from "../../stores/cloud";
import { useProjectStore } from "../../stores/project";
import { BACKUP_KIND_LABELS, formatBackupStats, formatBackupTime, formatBytes } from "../../lib/backup";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
import { FieldError } from "@/components/ui/field-error";

function CompareColumn({
  title,
  lines,
}: {
  title: string;
  lines: { label: string; value: string }[];
}) {
  return (
    <div className="rounded-lg border border-border p-3">
      <p className="mb-2 text-sm font-medium">{title}</p>
      <dl className="flex flex-col gap-1 text-xs">
        {lines.map((line) => (
          <div key={line.label} className="flex gap-2">
            <dt className="w-10 shrink-0 text-muted-foreground">{line.label}</dt>
            <dd className="min-w-0 flex-1 break-all">{line.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export function CloudConflictDialog() {
  const open = useCloudStore((s) => s.conflictOpen);
  const status = useCloudStore((s) => s.status);
  const localLatest = useCloudStore((s) => s.localLatest);
  const localUnavailable = useCloudStore((s) => s.localLatestUnavailable);
  const keepCloud = useCloudStore((s) => s.pullConflictKeepCloud);
  const busy = useCloudStore((s) => s.busy);
  const lastError = useCloudStore((s) => s.lastError);
  const closeConflict = useCloudStore((s) => s.closeConflict);
  const push = useCloudStore((s) => s.push);
  const configKind = useProjectStore((s) => s.config?.kind);
  const workspaceKind = resolveWorkspaceKind(configKind);

  if (!open) return null;

  const remote = status?.remote?.backups[0] ?? null;
  const showStats = workspaceKind === "novel";

  return (
    <Dialog open onOpenChange={(v) => !v && busy === null && closeConflict()}>
      <DialogContent width="lg">
        <DialogHeader>
          <DialogTitle>两边都有改动</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">
          云端和本机各自都有新备份——选一边作为当前内容，另一边不会丢：两边都会各留一份备份
          （保留云端 = 本机当前状态先自动快照；用本机覆盖 = 云端那份先下载存进本机备份）。
        </p>

        <div className="mt-1 grid grid-cols-2 gap-3">
          <CompareColumn
            title="云端那份"
            lines={
              remote === null
                ? [{ label: "状态", value: "（无法读取云端列表）" }]
                : [
                    { label: "时间", value: formatBackupTime(remote.createdAt) },
                    { label: "类型", value: BACKUP_KIND_LABELS[remote.kind] },
                    ...(remote.name !== undefined ? [{ label: "标签", value: remote.name }] : []),
                    { label: "设备", value: remote.device },
                ...(showStats && remote.stats !== undefined
                  ? [{ label: "统计", value: formatBackupStats(remote.stats) }]
                  : []),
                { label: "大小", value: formatBytes(remote.size) },
                  ]
            }
          />
          <CompareColumn
            title="本机最新份"
            lines={
              localLatest === null
                ? [{ label: "状态", value: "（本机还没有备份）" }]
                : [
                    { label: "时间", value: formatBackupTime(localLatest.createdAt) },
                    { label: "类型", value: BACKUP_KIND_LABELS[localLatest.kind] },
                    ...(localLatest.name !== undefined ? [{ label: "标签", value: localLatest.name }] : []),
                    { label: "设备", value: localLatest.device },
                ...(showStats && localLatest.stats !== undefined
                  ? [{ label: "统计", value: formatBackupStats(localLatest.stats) }]
                  : []),
                { label: "大小", value: formatBytes(localLatest.size) },
                  ]
            }
          />
        </div>

        {lastError !== null && <FieldError className="mt-1">{lastError}</FieldError>}
        {localUnavailable && (
          <FieldError className="mt-1">
            本机备份列表读取失败——无法确认本机有没有可用备份，先刷新设置页面板再裁决。
          </FieldError>
        )}
        {localLatest === null && !localUnavailable && (
          <p className="mt-1 text-xs text-muted-foreground">
            本机还没有备份，先在设置页「立即备份」生成一份，才能用本机覆盖云端。
          </p>
        )}

        <DialogFooter>
          <Button
            disabled={busy !== null || remote === null}
            loading={busy === "pull"}
            onClick={() => void keepCloud()}
          >
            保留云端（拉取覆盖本机）
          </Button>
          <Button
            disabled={busy !== null || localLatest === null || localUnavailable}
            loading={busy === "push"}
            onClick={() => void push({ force: true })}
          >
            用本机覆盖云端
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
