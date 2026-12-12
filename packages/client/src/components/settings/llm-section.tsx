import { useEffect, useState } from "react";
import { Alert, Button, Input, Menu, Tag, Typography } from "antd";
import { PlusOutlined, SearchOutlined } from "@ant-design/icons";
import {
  ApiError,
  CLIENT_NETWORK_ERROR,
  getSettingsLlm,
  updateSettingsLlm,
  type SettingsLlmConfig,
  type SettingsProviderInfo,
} from "../../lib/api";
import { credentialLabel, navProviderIds, unconfiguredProviders } from "../../lib/llm-providers";
import { useRegisterDirty } from "../../hooks/use-leave-guard";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
import { ProviderIcon } from "./provider-icon";
import { useUiStore, type ErrorBanner } from "../../stores/ui";
import { FieldError } from "@/components/ui/field-error";

function errorCodeOf(err: unknown): ErrorBanner["code"] {
  return err instanceof ApiError ? err.code : CLIENT_NETWORK_ERROR;
}

export function LlmSection() {
  const showToast = useUiStore((s) => s.showToast);
  const showError = useUiStore((s) => s.showError);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [settings, setSettings] = useState<SettingsLlmConfig | null>(null);
  const [pickedProviderId, setPickedProviderId] = useState<string | null>(null);
  const [keyDrafts, setKeyDrafts] = useState<Record<string, string>>({});
  const [keyErrors, setKeyErrors] = useState<Record<string, string | null>>({});
  const [addOpen, setAddOpen] = useState(false);
  const [addTargetId, setAddTargetId] = useState<string | null>(null);
  const [query, setQuery] = useState("");

  useRegisterDirty(Object.values(keyDrafts).some((draft) => draft.trim() !== ""));

  async function refresh() {
    try {
      const config = await getSettingsLlm();
      setSettings(config);
    } catch (err) {
      showError(errorCodeOf(err), "读取 LLM 配置失败");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  async function handleSaveKey(providerId: string): Promise<boolean> {
    const draft = (keyDrafts[providerId] ?? "").trim();
    if (!draft) {
      setKeyErrors((m) => ({ ...m, [providerId]: "请输入新 key" }));
      return false;
    }
    setKeyErrors((m) => ({ ...m, [providerId]: null }));
    setSaving(true);
    try {
      await updateSettingsLlm({ api_key: { provider: providerId, key: draft } });
      setKeyDrafts((d) => ({ ...d, [providerId]: "" }));
      showToast("Key 已保存，仅影响新请求");
      await refresh();
      return true;
    } catch (err) {
      if (errorCodeOf(err) === CLIENT_NETWORK_ERROR) {
        showError("CLIENT_NETWORK_ERROR", "无法连接服务，Key 未保存");
      } else {
        setKeyErrors((m) => ({ ...m, [providerId]: "保存失败，请重试" }));
      }
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function handleClearKey(providerId: string) {
    setKeyErrors((m) => ({ ...m, [providerId]: null }));
    setSaving(true);
    try {
      await updateSettingsLlm({ api_key: { provider: providerId, key: "" } });
      setKeyDrafts((d) => ({ ...d, [providerId]: "" }));
      showToast("Key 已清除");
      await refresh();
    } catch (err) {
      if (errorCodeOf(err) === CLIENT_NETWORK_ERROR) {
        showError("CLIENT_NETWORK_ERROR", "无法连接服务，Key 未清除");
      } else {
        setKeyErrors((m) => ({ ...m, [providerId]: "清除失败，请重试" }));
      }
    } finally {
      setSaving(false);
    }
  }

  function resetAddDialog() {
    setAddOpen(false);
    setAddTargetId(null);
    setQuery("");
  }

  async function handleAddSave(providerId: string) {
    if (await handleSaveKey(providerId)) {
      setPickedProviderId(providerId);
      resetAddDialog();
    }
  }

  if (loading) return <p className="text-sm text-muted-foreground">加载中…</p>;

  const providers = settings?.providers ?? [];
  const activeProviderId = settings?.provider ?? "";
  const navIds = new Set(navProviderIds(providers, activeProviderId, pickedProviderId));
  const navProviders = providers.filter((p) => navIds.has(p.id));
  const panelProvider: SettingsProviderInfo | null =
    providers.find((p) => p.id === pickedProviderId) ??
    providers.find((p) => p.id === activeProviderId) ??
    providers.find((p) => p.authConfigured) ??
    null;
  const panelIsCurrent = panelProvider !== null && activeProviderId === panelProvider.id;
  const currentModelLabel =
    providers
      .find((p) => p.id === activeProviderId)
      ?.models.find((m) => m.id === settings?.model)?.displayName ??
    settings?.model ??
    "";
  const addTarget = providers.find((p) => p.id === addTargetId) ?? null;
  const addCandidates = unconfiguredProviders(providers, query);
  const allConfigured = providers.length > 0 && providers.every((p) => p.authConfigured);

  return (
    <div className="flex flex-col gap-4">
      {settings === null ? (
        <p className="text-xs text-muted-foreground">模型配置读取失败，请刷新页面重试。</p>
      ) : (
        <div className="flex gap-4">
          <div className="w-40 shrink-0">
            {navProviders.length === 0 ? (
              <p className="px-1 text-xs text-muted-foreground">还没有配置 provider</p>
            ) : (
              <Menu
                mode="inline"
                selectedKeys={panelProvider === null ? [] : [panelProvider.id]}
                onClick={({ key }) => setPickedProviderId(key)}
                items={navProviders.map((p) => ({
                  key: p.id,
                  label: <span className="block truncate">{p.displayName}</span>,
                  title: p.displayName,
                  icon: <ProviderIcon id={p.id} />,
                }))}
              />
            )}

            <div className="mt-2">
              <Button size="small" block icon={<PlusOutlined />} onClick={() => setAddOpen(true)}>
                添加
              </Button>
            </div>
          </div>

          <div className="min-w-0 flex-1">
            {panelProvider === null ? (
              <p className="text-sm text-muted-foreground">
                还没有配置任何 AI 模型——点左侧「添加」选择要接入的 provider，保存 key 后即出现在列表。
              </p>
            ) : (
              <>
                <div className="mb-3 flex items-center gap-2">
                  <ProviderIcon id={panelProvider.id} size={18} />
                  <Typography.Title level={5}>{panelProvider.displayName}</Typography.Title>
                  {panelIsCurrent && <Tag>当前</Tag>}
                </div>
                <div className="flex flex-col gap-1">
                  <span className="text-xs text-muted-foreground">模型</span>
                  {panelIsCurrent ? (
                    <span className="text-sm">当前激活：{currentModelLabel}</span>
                  ) : (
                    <span className="text-xs text-muted-foreground">
                      打开项目后，在聊天栏切换激活模型
                    </span>
                  )}
                </div>
                <div className="mt-3 flex flex-col gap-1">
                  <span className="text-xs text-muted-foreground">
                    {credentialLabel(panelProvider)}
                  </span>
                  {!panelProvider.authConfigured && (
                    <FieldError as="span">
                      未配置凭证：聊天下拉已禁用此组，聊天不可用
                    </FieldError>
                  )}
                  <div className="flex gap-1.5">
                    <Input
                      size="small"
                      className="min-w-0 flex-1"
                      value={keyDrafts[panelProvider.id] ?? ""}
                      onChange={(e) =>
                        setKeyDrafts((d) => ({ ...d, [panelProvider.id]: e.target.value }))
                      }
                      placeholder="输入新 key（覆盖旧 key）"
                    />
                    <Button
                      size="small"
                      onClick={() => void handleSaveKey(panelProvider.id)}
                      disabled={saving}
                    >
                      保存
                    </Button>
                    {panelProvider.authConfigured &&
                      panelProvider.authSource !== "environment" && (
                        <Button
                          size="small"
                          onClick={() => void handleClearKey(panelProvider.id)}
                          disabled={saving}
                        >
                          清除
                        </Button>
                      )}
                  </div>
                  {keyErrors[panelProvider.id] && (
                    <FieldError as="span">
                      {keyErrors[panelProvider.id]}
                    </FieldError>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      <Dialog open={addOpen} onOpenChange={(open) => (open ? setAddOpen(true) : resetAddDialog())}>
        <DialogContent width="md">
          {addTarget === null ? (
            <>
              <DialogHeader>
                <DialogTitle>添加 provider</DialogTitle>
                <DialogDescription>
                  选择要接入的 provider；保存 key 成功后它才会出现在左侧列表。
                </DialogDescription>
              </DialogHeader>
              <Input
                autoFocus
                allowClear
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                prefix={<SearchOutlined className="text-muted-foreground" />}
                placeholder="搜索 provider…"
                aria-label="搜索 provider"
              />
              {addCandidates.length === 0 ? (
                <p className="py-2 text-sm text-muted-foreground">
                  {allConfigured ? "全部 provider 都已配置" : "没有匹配的 provider"}
                </p>
              ) : (
                <ul className="max-h-72 overflow-y-auto">
                  {addCandidates.map((p) => (
                    <li key={p.id}>
                      <button
                        type="button"
                        title={p.displayName}
                        onClick={() => setAddTargetId(p.id)}
                        className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm text-foreground transition-colors hover:bg-muted"
                      >
                        <ProviderIcon id={p.id} />
                        <span className="min-w-0 flex-1 truncate">{p.displayName}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <DialogFooter>
                <Button onClick={resetAddDialog}>取消</Button>
              </DialogFooter>
            </>
          ) : (
            <>
              <DialogHeader>
                <DialogTitle>
                  <span className="flex items-center gap-2">
                    <ProviderIcon id={addTarget.id} size={18} />
                    {addTarget.displayName}
                  </span>
                </DialogTitle>
                <DialogDescription>
                  填入 API key 并保存；key 写入 pi 配置目录的 auth.json（缺省 ~/.ai-editor/pi-agent），
                  不进项目文件。
                </DialogDescription>
              </DialogHeader>
              <div className="flex flex-col gap-1">
                <span className="text-xs text-muted-foreground">{credentialLabel(addTarget)}</span>
                <Input
                  autoFocus
                  value={keyDrafts[addTarget.id] ?? ""}
                  onChange={(e) => setKeyDrafts((d) => ({ ...d, [addTarget.id]: e.target.value }))}
                  placeholder="输入 API key"
                  aria-label={`${addTarget.displayName} API key`}
                />
                {keyErrors[addTarget.id] && (
                  <FieldError as="span">{keyErrors[addTarget.id]}</FieldError>
                )}
              </div>
              <DialogFooter>
                <Button onClick={resetAddDialog}>取消</Button>
                <Button
                  type="primary"
                  loading={saving}
                  disabled={saving}
                  onClick={() => void handleAddSave(addTarget.id)}
                >
                  保存
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      <Alert
        type="info"
        showIcon
        message={
          <div className="text-xs leading-relaxed">
            <p>
              · key 不进项目文件；保存后写入 pi 配置目录的 auth.json（缺省 ~/.ai-editor/pi-agent，可在
              「高级」更改；一家一条，值可以是字面 key、`$ENV_VAR` 引用或 `!命令`）
            </p>
            <p>
              · 该家在 auth.json 没有条目时才回落到 provider 内置环境变量（如 DEEPSEEK_API_KEY）——
              环境变量是兜底，不覆盖已保存的 key
            </p>
            <p>· 保存的 key 与模型切换仅影响新请求；进行中的对话不受扰动</p>
          </div>
        }
      />
    </div>
  );
}
