import { Button } from "antd";
import { MessageOutlined, ReloadOutlined } from "@ant-design/icons";
import { cn } from "../../lib/utils";
import { useUiStore } from "../../stores/ui";
import { useInflightReads } from "../../hooks/use-inflight-reads";

export function MainToolbar({
  chatOpen,
  onToggleChat,
  isDesktop,
  sidebarCollapsed,
  chatCollapsed,
}: {
  chatOpen: boolean;
  onToggleChat: () => void;
  isDesktop: boolean;
  sidebarCollapsed: boolean;
  chatCollapsed: boolean;
}) {
  const notifyDataChanged = useUiStore((s) => s.notifyDataChanged);
  const inflightReads = useInflightReads();

  return (
    <div
      className={cn(
        "flex h-12 shrink-0 items-center gap-3 border-b border-border",
        isDesktop && sidebarCollapsed ? "pl-12" : "pl-4",
        isDesktop && chatCollapsed ? "pr-12" : "pr-4",
      )}
    >
      <Button
        color="default" variant="text"
        size="small"
        className="ml-auto shrink-0"
        onClick={notifyDataChanged}
        loading={inflightReads > 0}
        icon={<ReloadOutlined className="text-base" />}
        aria-label="刷新数据"
        title="刷新数据"
      />
      {!isDesktop && (
        <Button
          color="default" variant={chatOpen ? "filled" : "text"}
          size="small"
          onClick={onToggleChat}
          icon={<MessageOutlined className="text-base" />}
          aria-label={chatOpen ? "关闭聊天面板" : "打开聊天面板"}
        />
      )}
    </div>
  );
}
