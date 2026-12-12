import { useEffect, useState } from "react";
import { Button, Input, Switch, Tag, Typography } from "antd";
import { putCloudConfig, testCloudConnection } from "../../lib/api";
import {
  AUTO_PUSH_THROTTLE_MS,
  MAX_CLOUD_BACKUPS,
  resolveWorkspaceKind,
  type CloudSyncState,
} from "@whispering233/ai-editor-shared";
import { cloudErrorText, cloudToastText, useCloudStore } from "../../stores/cloud";
import {
  BACKUP_FRESHNESS_LABELS,
  BACKUP_KIND_LABELS,
  compareBackupTime,
  formatBackupMeta,
  formatBackupTime,
  formatBytes,
  formatSyncRow,
} from "../../lib/backup";
import {
  EMPTY_CLOUD_CONFIG_FORM,
  buildCloudConfigPatch,
  cloudConfigFormFrom,
  isCloudConfigDirty,
  isCredentialHalfFilled,
  type CloudConfigForm,
} from "../../lib/cloud-config";
import { useUiStore } from "../../stores/ui";
import { useProjectStore } from "../../stores/project";
import { useRegisterDirty } from "../../hooks/use-leave-guard";
import { SectionCard } from "../ui/section-card";

const AUTO_PUSH_THROTTLE_HOURS = AUTO_PUSH_THROTTLE_MS / 3_600_000;
import { FieldError } from "@/components/ui/field-error";

const SYNC_STATE_LABELS: Record<CloudSyncState, string> = {
  unconfigured: "未配置云盘",
  "no-project": "未打开项目",
  unreachable: "云端检查失败（本地功能不受影响）",
  synced: "已同步",
  "local-ahead": "本机有未同步的改动（可推送）",
  "remote-ahead": "云端有更新（可拉取）",
  conflict: "两边都有改动——需裁决（保留云端 / 用本机覆盖）",
};

export function CloudBackupPanel() {
  const showToast = useUiStore((s) => s.showToast);

  const status = useCloudStore((s) => s.status);
  const statusFailed = useCloudStore((s) => s.statusFailed);
  const localLatest = useCloudStore((s) => s.localLatest);
  const localUnavailable = useCloudStore((s) => s.localLatestUnavailable);
  const busy = useCloudStore((s) => s.busy);
  const lastError = useCloudStore((s) => s.lastError);
  const refresh = useCloudStore((s) => s.refresh);
  const push = useCloudStore((s) => s.push);
  const openPullConfirm = useCloudStore((s) => s.openPullConfirm);

  const [form, setForm] = useState<CloudConfigForm>({ ...EMPTY_CLOUD_CONFIG_FORM });
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testError, setTestError] = useState<string | null>(null);
  const [switching, setSwitching] = useState(false);

  useEffect(() => {
    void refresh().then((next) => {
      if (next !== null) setForm(cloudConfigFormFrom(next));
    });
  }, [refresh]);

  const configured = status?.configured === true;
  const remoteHead = status?.remote?.backups[0] ?? null;
  const remoteBackups = status?.remote?.backups.slice(0, MAX_CLOUD_BACKUPS) ?? [];
  const autoPush = status?.autoPush === true;
  const backupFrequencyOff = useProjectStore((s) => s.config?.backupFrequencyMinutes === null);
  const configKind = useProjectStore((s) => s.config?.kind);
  const workspaceKind = resolveWorkspaceKind(configKind);
  const freshness = compareBackupTime(remoteHead, localLatest);
  const autoPushError = status?.local?.lastAutoPushError ?? null;
  const dirty = isCloudConfigDirty(form, status);
  useRegisterDirty(dirty);
  const halfFilled = isCredentialHalfFilled(form);
  const pulling = busy === "pull";
  const pushing = busy === "push";

  async function handleSave(): Promise<void> {
    if (saving) return;
    setSaving(true);
    try {
      await putCloudConfig(buildCloudConfigPatch(form));
      const next = await refresh();
      if (next !== null) setForm(cloudConfigFormFrom(next));
      showToast("云端配置已保存");
    } catch (err) {
      showToast(cloudErrorText(err, "无法连接服务，配置是否保存未确认"), "error");
    } finally {
      setSaving(false);
    }
  }

  async function handleTest(): Promise<void> {
    if (testing) return;
    setTesting(true);
    setTestError(null);
    try {
      const res = await testCloudConnection();
      showToast(
        res.leftoverWriteTestFile === true
          ? "连接成功（云盘不允许删除，根目录残留 .tmp- 测试文件，可手动删除）"
          : res.created
            ? "连接成功，已在云盘创建目录"
            : "连接成功（已写入并删除测试文件）",
      );
    } catch (err) {
      const message = cloudErrorText(err, "无法连接服务，测试未完成");
      setTestError(message);
      showToast(`${cloudToastText(message)}（完整信息见下方）`, "error");
    } finally {
      setTesting(false);
    }
  }

  async function handleAutoPush(next: boolean): Promise<void> {
    setSwitching(true);
    try {
      await putCloudConfig({ autoPush: next });
      await refresh();
      showToast(next ? "已开启自动推送" : "已关闭自动推送");
    } catch (err) {
      showToast(cloudErrorText(err, "自动推送开关未保存"), "error");
    } finally {
      setSwitching(false);
    }
  }

  const noLocalBackup = localLatest === null;

  return (
    <div className="flex flex-col gap-4">
      <SectionCard title="账号配置">
        <p className="mb-3 text-xs text-muted-foreground">
          把备份 zip 推送到你自己的 WebDAV 云盘（坚果云原生支持；其他云盘可用 rclone / AList 自建桥接）。
          云端是备份的另一块磁盘，本地数据不依赖它，随时可以停用。地址填**云盘根**即可
          （如 <code>https://dav.jianguoyun.com/dav</code>）：应用会在它下面自动建立并使用
          <code>ai-editor/</code> 子目录，你的云盘根不会散落书籍目录。
        </p>

        <div className="flex flex-col gap-2">
          <Input
            value={form.url}
            onChange={(e) => setForm((f) => ({ ...f, url: e.target.value }))}
            placeholder="WebDAV 地址（云盘根，如 https://dav.jianguoyun.com/dav）"
            aria-label="WebDAV 地址"
          />
          <Input
            value={form.username}
            onChange={(e) => setForm((f) => ({ ...f, username: e.target.value }))}
            placeholder="用户名（坚果云填注册邮箱）"
            aria-label="WebDAV 用户名"
          />
          <Input.Password
            value={form.password}
            onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
            placeholder={configured ? "应用密码已保存（留空则不修改）" : "应用密码"}
            aria-label="WebDAV 应用密码"
          />
          <Input
            value={form.device}
            onChange={(e) => setForm((f) => ({ ...f, device: e.target.value }))}
            placeholder="设备名（如 家里的台式机；留空用本机名）"
            aria-label="设备名"
          />
        </div>

        {halfFilled && (
          <FieldError className="mt-2">
            地址与用户名要么都填、要么都清空（都清空 = 关闭云存档，密码会一并丢弃）；当前不会提交密码
          </FieldError>
        )}
        {!configured && status !== null && !halfFilled && (
          <p className="mt-2 text-xs text-muted-foreground">填写地址与用户名/应用密码并保存后即可测试连接。</p>
        )}
        {testError !== null && (
          <p className="mt-2 break-all text-xs text-error-text">测试连接失败：{testError}</p>
        )}
        {configured && (
          <p className="mt-2 text-xs text-muted-foreground">
            应用密码已保存（接口从不回传密码，所以这里不回显；要改就直接输入新密码，留空 = 保持不变）。
          </p>
        )}
        {statusFailed && <FieldError className="mt-2">云端配置读取失败，请刷新页面重试。</FieldError>}

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button type="primary" disabled={!dirty || saving} loading={saving} onClick={() => void handleSave()}>
            保存
          </Button>
          <Button disabled={!configured || testing} loading={testing} onClick={() => void handleTest()}>
            测试连接
          </Button>
          <span className="text-xs text-muted-foreground">测试连接使用已保存的配置</span>
        </div>

        <p className="mt-3 text-xs text-muted-foreground">
          凭据以明文保存在本机 .ai-editor/cloud.json（权限 600），不进项目文件、不进备份包；接口响应从不回传密码。
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          设备名决定备份文件名里的来源段：留空 = 用本机名派生（当前会写成{" "}
          <span className="font-medium">{status?.device ?? "（读取中）"}</span>）；填了并保存则固定为它，
          换机器名也不会自动跟随。免费云盘有上传流量限制（如坚果云免费账户 1GB/月），
          开启自动推送会持续消耗配额。
        </p>
      </SectionCard>

      <SectionCard title="自动推送">
        <p className="mb-2 text-xs text-muted-foreground">
          随自动备份频率触发：创作数据（正文、参考资料、大纲、项目设置、项目规则、本书提示词）有变更、且最新备份已涵盖时才推，两次自动推送至少间隔 {AUTO_PUSH_THROTTLE_HOURS} 小时；关闭项目与手动备份后各额外触发一次，
          且不受 {AUTO_PUSH_THROTTLE_HOURS} 小时节流限制（关闭项目那次若「有改动未进最新备份」则跳过）；
          聊天记录不进包、不会上云。备份频率关闭时不会自动推送；自动推送关闭时仍可在下方面板手动推送。
        </p>
        <div className="flex items-center gap-2">
          <Switch
            checked={autoPush}
            loading={switching}
            disabled={!configured}
            onChange={(next) => void handleAutoPush(next)}
            aria-label="自动推送开关"
          />
          <span className="text-sm">{autoPush ? "已开启" : "已关闭"}</span>
          {!configured && <span className="text-xs text-muted-foreground">先完成账号配置</span>}
        </div>
        {autoPush && backupFrequencyOff && (
          <p className="mt-2 text-xs text-muted-foreground">
            当前自动备份频率为「关闭」→ 自动推送不会触发（至少选一个备份频率）
          </p>
        )}
      </SectionCard>

      <SectionCard title="同步状态">
        <div className="flex flex-col gap-1 text-xs text-muted-foreground">
          <span className="flex flex-wrap items-baseline gap-x-1.5">
            <span className="shrink-0">云端最新份</span>
            <span className="min-w-0 break-all">
              {remoteHead === null
                ? configured
                  ? "（云端还没有备份）"
                  : "（未配置）"
                : formatSyncRow(remoteHead, workspaceKind)}
            </span>
            {freshness !== null && <Tag className="ml-auto shrink-0">{BACKUP_FRESHNESS_LABELS[freshness]}</Tag>}
          </span>
          <span className="flex flex-wrap items-baseline gap-x-1.5">
            <span className="shrink-0">本机最新份</span>
            <span className="min-w-0 break-all">
              {localUnavailable
                ? "（读取失败——见下方提示）"
                : localLatest === null
                  ? "（无可用备份，先「立即备份」）"
                  : formatSyncRow(localLatest, workspaceKind)}
            </span>
          </span>
          <span className="flex flex-wrap items-baseline gap-x-1.5">
            <span className="shrink-0">上次同步</span>
            <span className="min-w-0 break-all">
              {status?.local?.lastSyncAt == null
                ? "（还没同步过）"
                : `${formatBackupTime(status.local.lastSyncAt)} · ${status.local.lastPushedFileName ?? "（无记录）"}`}
              {status?.local?.dirty === true ? " · 有未同步改动" : ""}
            </span>
          </span>
          <span>
            状态：{status === null ? "读取中…" : SYNC_STATE_LABELS[status.state]}
            {status?.errorCode !== undefined ? `（${status.errorCode}）` : ""}
          </span>
        </div>

        {status?.local?.backupStale === true && (
          <p className="mt-2 text-xs text-muted-foreground">
            本机有改动未进最新备份（最新备份：{status.local.latestBackupFileName ?? "（还没有备份）"}）——云端只会上传旧份，
            先「立即备份」（或点左栏「同步云端」时选择处理方式）。
          </p>
        )}

        {autoPushError !== null && (
          <FieldError className="mt-2">
            自动推送失败（{formatBackupTime(autoPushError.at)} · {autoPushError.code}）：{autoPushError.message}
            {autoPushError.code === "CLOUD_CONFLICT"
              ? "——请用上方「推送到云端」手动裁决（冲突时可在裁决框选择用本机覆盖云端）"
              : ""}
          </FieldError>
        )}

        {remoteBackups.length > 0 && (
          <ul className="mt-3 divide-y divide-hairline-soft rounded-lg border border-border">
            {remoteBackups.map((entry, index) => (
              <li key={entry.fileName} className="flex items-center gap-2 px-2 py-1.5">
                <span className="min-w-0 flex-1 truncate text-sm" title={entry.fileName}>
                  <Typography.Text type="secondary">{formatBackupTime(entry.createdAt)}</Typography.Text>
                  <Tag className="ml-1.5">{BACKUP_KIND_LABELS[entry.kind]}</Tag>
                  {entry.name !== undefined ? <Typography.Text strong>{entry.name}</Typography.Text> : null}
                  {index === 0 ? <Tag className="ml-1.5">云端最新</Tag> : null}
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {formatBackupMeta(entry, workspaceKind)} · {formatBytes(entry.size)}
                </span>
                <Button size="small" disabled={pulling} onClick={() => openPullConfirm(entry)}>
                  拉取
                </Button>
              </li>
            ))}
          </ul>
        )}

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button disabled={!configured || noLocalBackup || pushing} loading={pushing} onClick={() => void push()}>
            推送到云端
          </Button>
          <Button
            disabled={remoteHead === null || pulling}
            loading={pulling}
            onClick={() => remoteHead !== null && openPullConfirm(remoteHead)}
          >
            拉取云端最新
          </Button>
          {remoteHead !== null && (
            <span className="text-xs text-muted-foreground">
              云端已有 {status?.remote?.backups.length ?? 0} 份（保留最近 5 份）；拉取会用云端那份覆盖三文件与可选项目文件
              （AGENTS.md / prompts.json 同属覆盖组；包内没有对应文件时本机文件会被清除），本机对话历史不受影响（会话是纯本地目录）
            </span>
          )}
        </div>

        {lastError !== null && <FieldError className="mt-2">{lastError}</FieldError>}
      </SectionCard>
    </div>
  );
}
