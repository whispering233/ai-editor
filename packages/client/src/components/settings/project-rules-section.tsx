import { useEffect, useState } from "react";
import { Button, Input, Typography } from "antd";
import { ApiError, CLIENT_NETWORK_ERROR } from "../../lib/api";
import { useRegisterDirty } from "../../hooks/use-leave-guard";
import { useProjectStore } from "../../stores/project";
import { useUiStore } from "../../stores/ui";
import { SaveError } from "@/components/ui/save-error";

function errorCodeOf(err: unknown): string {
  return err instanceof ApiError ? err.code : CLIENT_NETWORK_ERROR;
}

export function ProjectRulesSection() {
  const showToast = useUiStore((s) => s.showToast);
  const showError = useUiStore((s) => s.showError);
  const notifyDataChanged = useUiStore((s) => s.notifyDataChanged);
  const config = useProjectStore((s) => s.config);
  const configLoading = useProjectStore((s) => s.configLoading);
  const agents = useProjectStore((s) => s.agents);
  const agentsProjectId = useProjectStore((s) => s.agentsProjectId);
  const agentsLoading = useProjectStore((s) => s.agentsLoading);
  const agentsError = useProjectStore((s) => s.agentsError);
  const agentsExternalModified = useProjectStore((s) => s.agentsExternalModified);
  const loadAgents = useProjectStore((s) => s.loadAgents);
  const saveAgents = useProjectStore((s) => s.saveAgents);

  const [agentsContent, setAgentsContent] = useState("");
  const [agentsLoadedFor, setAgentsLoadedFor] = useState<string | null>(null);
  const [agentsSaving, setAgentsSaving] = useState(false);
  const [agentsErrorLocal, setAgentsErrorLocal] = useState<string | null>(null);
  const [externalModified, setExternalModified] = useState(false);

  const dirty =
    agents !== null && agentsProjectId === config?.id && agentsContent !== agents.content;
  useRegisterDirty(dirty);

  useEffect(() => {
    const state = useProjectStore.getState();
    if (state.config === null && !state.configLoading) {
      void state.loadConfig();
    }
  }, []);

  useEffect(() => {
    if (config === null) {
      setAgentsLoadedFor(null);
      setAgentsContent("");
      setExternalModified(false);
      return;
    }
    if (config.id !== agentsLoadedFor) {
      setAgentsLoadedFor(config.id);
      setAgentsContent("");
      setExternalModified(false);
      void loadAgents();
    }
  }, [config, agentsLoadedFor]);

  useEffect(() => {
    if (agents !== null && agentsProjectId === config?.id) {
      setAgentsContent(agents.content);
      setExternalModified(agentsExternalModified);
    }
  }, [agents, agentsProjectId, config, agentsExternalModified]);

  async function handleSaveAgents() {
    setAgentsErrorLocal(null);
    setAgentsSaving(true);
    try {
      await saveAgents(agentsContent);
      showToast("规则已保存，仅影响新请求");
      notifyDataChanged();
    } catch (err) {
      if (errorCodeOf(err) === CLIENT_NETWORK_ERROR) {
        showError("CLIENT_NETWORK_ERROR", "无法连接服务，规则未保存");
      } else {
        setAgentsErrorLocal("保存失败，请重试");
      }
    } finally {
      setAgentsSaving(false);
    }
  }

  return (
    <div>
      <Typography.Title level={5}>项目规则</Typography.Title>
      <p className="mt-1 mb-1 text-xs text-muted-foreground">
        编辑项目目录下 AGENTS.md 文件内容，注入 AI 上下文「## 项目设定」段（每轮有效）；空 = 整段跳过
      </p>
      <p className="mb-2 text-xs text-muted-foreground">
        可直接在文件管理器中编辑 AGENTS.md（外部修改后此处会提示刷新/重新加载）
      </p>
      {externalModified && <SaveError className="mb-2">文件已被外部修改，请刷新/重新加载</SaveError>}
      <Input.TextArea
        value={agentsContent}
        onChange={(e) => setAgentsContent(e.target.value)}
        rows={6}
        disabled={config === null || config.id !== agentsLoadedFor || agentsLoading}
        placeholder="输入项目规则/行业要求…"
      />
      <div className="mt-2 flex items-center gap-3">
        <Button
          type="primary"
          onClick={() => void handleSaveAgents()}
          disabled={agentsSaving || config === null || config.id !== agentsLoadedFor}
        >
          保存规则
        </Button>
        {config === null && !configLoading && (
          <span className="text-xs text-muted-foreground">打开项目后可用</span>
        )}
      </div>
      {agentsErrorLocal && <SaveError className="mt-1">{agentsErrorLocal}</SaveError>}
      {agentsError !== null && agentsError !== "NO_PROJECT_OPEN" && (
        <SaveError className="mt-1">规则文件加载失败，请重试</SaveError>
      )}
    </div>
  );
}
