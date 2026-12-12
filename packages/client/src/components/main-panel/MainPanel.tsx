import { useEffect, useLayoutEffect, type ReactNode } from "react";
import { FloatButton } from "antd";
import { CommentOutlined } from "@ant-design/icons";
import type { Route } from "../../hooks/use-route";
import { MIDDLE_MIN_WIDTH } from "../../hooks/use-panels";
import { useProjectStore } from "../../stores/project";
import { useChatStore } from "../../stores/chat";
import { useUiStore } from "../../stores/ui";
import { MainToolbar } from "./MainToolbar";
import { StatsHud } from "../stats/stats-hud";

export function MainPanel({
  route,
  chatOpen,
  onToggleChat,
  onOpenChat,
  isDesktop,
  sidebarCollapsed,
  chatCollapsed,
  focusMode = false,
  children,
}: {
  route: Route;
  chatOpen: boolean;
  onToggleChat: () => void;
  onOpenChat: () => boolean;
  isDesktop: boolean;
  sidebarCollapsed: boolean;
  chatCollapsed: boolean;
  focusMode?: boolean;
  children: ReactNode;
}) {
  const loadConfig = useProjectStore((s) => s.loadConfig);
  const config = useProjectStore((s) => s.config);
  const currentFocus = useUiStore((s) => s.currentFocus);
  const setFocusContext = useChatStore((s) => s.setFocusContext);
  const requestFocusInput = useChatStore((s) => s.requestFocusInput);
  const clearCurrentFocus = useUiStore((s) => s.clearCurrentFocus);
  const setFocusMode = useUiStore((s) => s.setFocusMode);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  useLayoutEffect(() => {
    clearCurrentFocus();
    setFocusMode(false);
  }, [route.path, clearCurrentFocus, setFocusMode]);

  return (
    <main
      className="relative flex min-w-0 flex-[5_1_50%] flex-col"
      style={isDesktop ? { flex: "1 1 0%", minWidth: MIDDLE_MIN_WIDTH } : undefined}
    >
      {!focusMode && (
        <MainToolbar
          chatOpen={chatOpen}
          onToggleChat={onToggleChat}
          isDesktop={isDesktop}
          sidebarCollapsed={sidebarCollapsed}
          chatCollapsed={chatCollapsed}
        />
      )}
      <div className="min-h-0 flex-1 overflow-y-auto p-6">{children}</div>
      <StatsHud focusMode={focusMode} />
      {!focusMode && (
        <FloatButton
          icon={<CommentOutlined className="text-xl" />}
          type="primary"
          aria-label="问 AI"
          tooltip={{
            title: !config
              ? "打开项目后可用"
              : currentFocus?.focus_deduction === true
                ? "带着推演边界去问 AI"
                : currentFocus
                  ? "带着当前页面上下文去问 AI"
                  : "去问 AI",
            placement: "left",
          }}
          onClick={() => {
            if (!config) {
              useUiStore.getState().showToast("打开项目后可用", "info");
              return;
            }
            setFocusContext(currentFocus);
            requestFocusInput();
            const opened = onOpenChat();
            if (!currentFocus && !opened) {
              useUiStore.getState().showToast("未选中具体条目，可直接在右栏提问", "info");
            }
          }}
          style={{ position: "absolute", insetInlineEnd: 16, bottom: 16, zIndex: 30 }}
        />
      )}
    </main>
  );
}
