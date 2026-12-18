import { useEffect, useRef, useState } from "react";
import { Button, Input, Select, Skeleton, Tag, Typography } from "antd";
import { CheckOutlined, CloseOutlined, EditOutlined } from "@ant-design/icons";
import {
  ApiError,
  CLIENT_NETWORK_ERROR,
  createProjectBackup,
  getProjectBackups,
  renameProjectBackup,
  restoreProjectBackup,
  type BackupEntry,
  type UpdateProjectConfigBody,
} from "../../lib/api";
import {
  BACKUP_FREQUENCY_OPTIONS,
  BACKUP_KIND_LABELS,
  formatBackupMeta,
  formatBackupTime,
  formatBytes,
} from "../../lib/backup";
import { MAX_BACKUP_NAME_LENGTH, resolveWorkspaceKind, type WorkspaceKind } from "@whispering233/ai-editor-shared";
import { useProjectStore } from "../../stores/project";
import { useUiStore } from "../../stores/ui";
import { useChatStore } from "../../stores/chat";
import { ConfirmDialog } from "../outline/dialogs";
import { FieldError } from "@/components/ui/field-error";

let backupListSeq = 0;

function restoreDescription(entry: BackupEntry, workspaceKind: WorkspaceKind): string {
  const meta = formatBackupMeta(entry, workspaceKind);
  const parts = [
    formatBackupTime(entry.createdAt),
    BACKUP_KIND_LABELS[entry.kind],
    ...(entry.name !== undefined ? [entry.name] : []),
    meta,
    formatBytes(entry.size),
  ];
  return `${parts.join(" · ")}。将覆盖当前项目数据；覆盖前会自动备份当前状态（可回退）`;
}

interface BackupRenameState {
  fileName: string;
  value: string;
  saving: boolean;
  error: string | null;
}

interface BackupHistoryListProps {
  backups: BackupEntry[] | null;
  backupsLoading: boolean;
  backupsError: string | null;
  workspaceKind: WorkspaceKind;
  renaming: BackupRenameState | null;
  onRetry: () => void;
  onRenameValueChange: (value: string) => void;
  onRenameSubmit: () => void;
  onRenameCancel: () => void;
  onRenameBlur: () => void;
  onStartRename: (entry: BackupEntry) => void;
  onRestore: (entry: BackupEntry) => void;
}

function BackupHistoryList({
  backups,
  backupsLoading,
  backupsError,
  workspaceKind,
  renaming,
  onRetry,
  onRenameValueChange,
  onRenameSubmit,
  onRenameCancel,
  onRenameBlur,
  onStartRename,
  onRestore,
}: BackupHistoryListProps) {
  if (backupsLoading && backups === null) {
    return (
      <div className="p-2">
        <Skeleton active title={false} paragraph={{ rows: 2 }} />
      </div>
    );
  }
  if (backupsError !== null) {
    return (
      <div className="flex items-center justify-between px-2 py-2">
        <span className="text-xs text-muted-foreground">
          {backupsError === CLIENT_NETWORK_ERROR ? "无法连接服务" : "备份列表加载失败"}
        </span>
        <Button size="small" onClick={onRetry}>
          重试
        </Button>
      </div>
    );
  }
  if (backups !== null && backups.length === 0) {
    return (
      <p className="px-2 py-3 text-xs text-muted-foreground">
        暂无备份，自动备份将在数据变更后按频率生成
      </p>
    );
  }
  if (backups === null) return null;
  return (
    <ul className="divide-y divide-hairline-soft">
      {backups.map((b) => {
        const editing = renaming !== null && renaming.fileName === b.fileName;
        const meta = formatBackupMeta(b, workspaceKind);
        return (
          <li key={b.fileName} className="px-2 py-1.5">
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-sm" title={b.fileName}>
                <Typography.Text type="secondary">
                  {formatBackupTime(b.createdAt)}
                </Typography.Text>
                <Tag className="ml-1.5">{BACKUP_KIND_LABELS[b.kind]}</Tag>
                {!editing && b.name !== undefined ? (
                  <Typography.Text strong>{b.name}</Typography.Text>
                ) : null}
              </span>                        {!editing ? (
                <span className="shrink-0 text-xs text-muted-foreground">
                  {formatBytes(b.size)}
                </span>
              ) : null}
              {editing ? (
                <>
                  <Input
                    autoComplete="off"
                    size="small"
                    value={renaming.value}
                    onChange={(e) => onRenameValueChange(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") onRenameSubmit();
                      else if (e.key === "Escape") onRenameCancel();
                    }}
                    onBlur={onRenameBlur}
                    maxLength={MAX_BACKUP_NAME_LENGTH}
                    disabled={renaming.saving}
                    autoFocus
                    aria-label="备份新名称"
                    style={{ width: 144 }}
                  />
                  <Button
                    color="default" variant="text"
                    size="small"
                    onClick={onRenameSubmit}
                    disabled={renaming.saving}
                    loading={renaming.saving}
                    onMouseDown={(e) => e.preventDefault()}
                    aria-label="确认重命名"
                    title="确认（Enter）"
                    icon={<CheckOutlined />}
                  />
                  <Button
                    color="default" variant="text"
                    size="small"
                    onClick={onRenameCancel}
                    disabled={renaming.saving}
                    onMouseDown={(e) => e.preventDefault()}
                    aria-label="取消重命名"
                    title="取消（Esc）"
                    icon={<CloseOutlined />}
                  />
                </>
              ) : (
                <>
                  <Button
                    color="default" variant="text"
                    size="small"
                    onClick={() => onStartRename(b)}
                    aria-label={`重命名备份 ${formatBackupTime(b.createdAt)}`}
                    title="重命名"
                    icon={<EditOutlined />}
                  />
                  <Button size="small" onClick={() => onRestore(b)}>
                    加载
                  </Button>
                </>
              )}
            </div>
            <p className="mt-0.5 truncate text-xs text-muted-foreground" title={meta}>
              {meta}
            </p>
            {editing && renaming.error !== null ? (
              <FieldError className="mt-1">{renaming.error}</FieldError>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

export function AutoBackupPanel() {
  const showToast = useUiStore((s) => s.showToast);
  const showError = useUiStore((s) => s.showError);
  const notifyDataChanged = useUiStore((s) => s.notifyDataChanged);
  const config = useProjectStore((s) => s.config);
  const configLoading = useProjectStore((s) => s.configLoading);
  const updateConfig = useProjectStore((s) => s.updateConfig);
  const loadConfig = useProjectStore((s) => s.loadConfig);
  const loadOutline = useProjectStore((s) => s.loadOutline);
  const workspaceKind = resolveWorkspaceKind(config?.kind);

  const [frequencySaving, setFrequencySaving] = useState(false);
  const [backups, setBackups] = useState<BackupEntry[] | null>(null);
  const [backupsLoading, setBackupsLoading] = useState(false);
  const [backupsError, setBackupsError] = useState<string | null>(null);
  const [backupNowRunning, setBackupNowRunning] = useState(false);
  const [restoreTarget, setRestoreTarget] = useState<BackupEntry | null>(null);
  const [backupName, setBackupName] = useState("");
  const [renaming, setRenaming] = useState<BackupRenameState | null>(null);
  const renamingRef = useRef(renaming);
  renamingRef.current = renaming;

  async function loadBackups() {
    if (useProjectStore.getState().config === null) return;
    const seq = ++backupListSeq;
    setBackupsLoading(true);
    setBackupsError(null);
    try {
      const res = await getProjectBackups();
      if (seq !== backupListSeq) return;
      setBackups(res.backups);
    } catch (err) {
      if (seq !== backupListSeq) return;
      const code = err instanceof ApiError ? err.code : CLIENT_NETWORK_ERROR;
      setBackupsError(code);
    } finally {
      if (seq === backupListSeq) setBackupsLoading(false);
    }
  }

  const projectId = config?.id ?? null;
  const prevProjectId = useRef<string | null>(null);
  useEffect(() => {
    if (projectId === null) {
      backupListSeq++;
      setBackups(null);
      setBackupsError(null);
      setRestoreTarget(null);
      setRenaming(null);
      prevProjectId.current = null;
      return;
    }
    if (prevProjectId.current !== projectId) {
      prevProjectId.current = projectId;
      void loadBackups();
    }
  }, [projectId]);

  async function handleFrequencyChange(raw: string) {
    if (config === null) return;
    const value = raw === "null" ? null : Number(raw);
    if (value === config.backupFrequencyMinutes) return;
    setFrequencySaving(true);
    try {
      await updateConfig({
        backup_frequency_minutes: value as UpdateProjectConfigBody["backup_frequency_minutes"],
      });
      showToast(value === null ? "已关闭自动备份" : `自动备份频率已设为每 ${value} 分钟`);
    } catch (err) {
      if (err instanceof ApiError && err.code === CLIENT_NETWORK_ERROR) {
        showError("CLIENT_NETWORK_ERROR", "无法连接服务，频率未保存");
      } else {
        showToast("频率保存失败，请重试", "error");
      }
    } finally {
      setFrequencySaving(false);
    }
  }

  async function handleBackupNow() {
    if (config === null || backupNowRunning) return;
    setBackupNowRunning(true);
    try {
      const name = backupName.trim();
      await createProjectBackup(name.length > 0 ? name : undefined);
      setBackupName("");
      showToast(name.length > 0 ? `已备份「${name}」` : "已备份");
      await loadBackups();
    } catch (err) {
      showToast(
        err instanceof ApiError && err.code !== CLIENT_NETWORK_ERROR
          ? err.message
          : "无法连接服务，备份失败",
        "error",
      );
    } finally {
      setBackupNowRunning(false);
    }
  }

  async function handleRestore() {
    if (restoreTarget === null) return;
    const res = await restoreProjectBackup(restoreTarget.fileName);
    showToast(`已恢复备份，覆盖前状态已自动快照（${res.snapshot.fileName}）`);
    await Promise.all([loadConfig(), loadOutline()]);
    notifyDataChanged();
    useChatStore.getState().clearSessions();
    void useChatStore.getState().loadSessions();
    void loadBackups();
  }

  async function handleRenameSubmit() {
    if (renaming === null || renaming.saving) return;
    const originalName = backups?.find((b) => b.fileName === renaming.fileName)?.name ?? "";
    const trimmed = renaming.value.trim();
    if (trimmed === originalName) {
      setRenaming(null);
      return;
    }
    setRenaming({ ...renaming, saving: true, error: null });
    try {
      await renameProjectBackup(renaming.fileName, renaming.value);
      setRenaming(null);
      showToast(trimmed.length > 0 ? `已重命名「${trimmed}」` : "已清除备份名称");
      await loadBackups();
    } catch (err) {
      const message =
        err instanceof ApiError && err.code !== CLIENT_NETWORK_ERROR
          ? err.message
          : "无法连接服务，重命名失败";
      if (renamingRef.current === null) {
        showToast(message, "error");
        return;
      }
      setRenaming((r) => (r === null ? r : { ...r, saving: false, error: message }));
    }
  }

  const frequencyValue =
    config === null
      ? ""
      : BACKUP_FREQUENCY_OPTIONS.some(
            (o) => String(o.value) === String(config.backupFrequencyMinutes),
          )
        ? String(config.backupFrequencyMinutes)
        : "null";

  return (
    <div>
      <Typography.Title level={5}>自动备份</Typography.Title>
      <p className="mt-1 mb-2 text-xs text-muted-foreground">
        跟随当前工作区：备份与频率均为当前工作区独立；服务运行期间按频率自动备份，有变更才生成新备份；每个工作区保留最近
        20 份
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Select
          size="small"
          value={frequencyValue}
          onChange={(value) => void handleFrequencyChange(String(value))}
          disabled={config === null || frequencySaving}
          aria-label="自动备份频率"
          options={BACKUP_FREQUENCY_OPTIONS.map((opt) => ({
            value: String(opt.value),
            label: opt.label,
          }))}
          className="min-w-[130px]"
        />
        <Input
          autoComplete="off"
          size="small"
          value={backupName}
          onChange={(e) => setBackupName(e.target.value)}
          maxLength={MAX_BACKUP_NAME_LENGTH}
          placeholder="备份名称（可选）"
          aria-label="备份名称（可选）"
          disabled={config === null}
          style={{ width: 144 }}
        />
        <Button
          type="primary"
          size="small"
          onClick={() => void handleBackupNow()}
          disabled={config === null}
          loading={backupNowRunning}
        >
          立即备份
        </Button>
      </div>
      {config === null && !configLoading && (
        <p className="mt-1 text-xs text-muted-foreground">打开项目后可用</p>
      )}

      {config !== null && (
        <div className="mt-3">
          <p className="mb-1 text-xs font-semibold text-muted-foreground">历史备份</p>
          <div className="overflow-hidden rounded-lg border border-border">
            <BackupHistoryList
              backups={backups}
              backupsLoading={backupsLoading}
              backupsError={backupsError}
              workspaceKind={workspaceKind}
              renaming={renaming}
              onRetry={() => void loadBackups()}
              onRenameValueChange={(value) =>
                setRenaming((r) => (r === null ? r : { ...r, value, error: null }))
              }
              onRenameSubmit={() => void handleRenameSubmit()}
              onRenameCancel={() => setRenaming(null)}
              onRenameBlur={() => {
                if (!renamingRef.current?.saving) setRenaming(null);
              }}
              onStartRename={(entry) =>
                setRenaming({
                  fileName: entry.fileName,
                  value: entry.name ?? "",
                  saving: false,
                  error: null,
                })
              }
              onRestore={(entry) => setRestoreTarget(entry)}
            />
          </div>
        </div>
      )}

      {restoreTarget !== null && (
        <ConfirmDialog
          title="加载备份"
          description={restoreDescription(restoreTarget, workspaceKind)}
          confirmLabel="确认加载"
          danger
          onConfirm={handleRestore}
          onClose={() => setRestoreTarget(null)}
        />
      )}
    </div>
  );
}
