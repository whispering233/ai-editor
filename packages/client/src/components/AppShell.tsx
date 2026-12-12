import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { resolveWorkspaceKind } from "@whispering233/ai-editor-shared";
import type { Route } from "../hooks/use-route";
import { usePanels } from "../hooks/use-panels";
import { useCloudStore } from "../stores/cloud";
import { useProjectStore } from "../stores/project";
import { useChatStore } from "../stores/chat";
import { useZoomNotice } from "../hooks/use-zoom-notice";
import { useAboutRequest } from "../hooks/use-about-request";
import { RELEASE_NOTES } from "../lib/release-notes";
import { isCommandPaletteShortcut } from "../lib/command-palette";
import { useUiStore } from "../stores/ui";
import { cn } from "../lib/utils";
import { desktopBridge } from "../lib/desktop";
import { flushSucceeded } from "../lib/desktop-flush";
import { panelShortcutFor } from "../lib/panel-shortcuts";
import { triggerSaveShortcut } from "../lib/save-shortcut";
import { documentTitleForRoute } from "../lib/document-title";
import { findNode } from "../lib/outline-tree";
import { ChatPanel } from "./chat/ChatPanel";
import { AboutDialog } from "./about-dialog";
import { FeedbackHost } from "./feedback/FeedbackHost";
import { CloudConflictDialog } from "./settings/cloud-conflict-dialog";
import { CloudPullConfirm } from "./settings/cloud-pull-confirm";
import { CloudStaleBackupDialog } from "./settings/cloud-stale-backup-dialog";
import { MainPanel } from "./main-panel/MainPanel";
import { ShellPanelToggles } from "./main-panel/shell-panel-toggles";
import { NavRail } from "./nav/NavRail";
import { CommandPalette } from "./search/command-palette";
import { ResizeHandle } from "./ui/resize-handle";

export function AppShell({ route, children }: { route: Route; children: ReactNode }) {
  const [chatOpen, setChatOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const { layout, isDesktop, dragSide, toggleCollapse, startResize, moveResize, endResize } =
    usePanels();
  const isDragging = dragSide !== null;
  const focusMode = useUiStore((s) => s.focusMode);
  const chatSuppressed = useUiStore((s) => s.chatPanelSuppressed);
  const chatVisible = !layout.collapsedChat && !chatSuppressed;

  const openChat = useCallback(() => {
    if (!isDesktop) {
      if (chatOpen) return false;
      setChatOpen(true);
      return true;
    }
    if (layout.collapsedChat) {
      toggleCollapse("chat");
      return true;
    }
    return false;
  }, [chatOpen, isDesktop, layout.collapsedChat, toggleCollapse]);

  const chatOpenRequest = useUiStore((s) => s.chatOpenRequest);
  const requestFocusInput = useChatStore((s) => s.requestFocusInput);
  const lastChatOpenRequest = useRef(chatOpenRequest);
  useEffect(() => {
    if (chatOpenRequest === lastChatOpenRequest.current) return;
    lastChatOpenRequest.current = chatOpenRequest;
    openChat();
    requestFocusInput();
  }, [chatOpenRequest, openChat, requestFocusInput]);

  useEffect(() => {
    const bridge = desktopBridge();
    if (!bridge) return;
    return bridge.onFlushRequest(() => flushSucceeded(triggerSaveShortcut()));
  }, []);

  useZoomNotice();

  const about = useAboutRequest();

  useEffect(() => {
    if (!isDesktop || focusMode) return;
    function onKeyDown(e: KeyboardEvent) {
      const panel = panelShortcutFor({
        key: e.key,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        altKey: e.altKey,
        shiftKey: e.shiftKey,
        target: e.target instanceof Element ? e.target : null,
      });
      if (panel === null || e.repeat) return;
      e.preventDefault();
      toggleCollapse(panel);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isDesktop, focusMode, toggleCollapse]);

  const workspaceKind = useProjectStore((s) => resolveWorkspaceKind(s.config?.kind ?? null));
  useEffect(() => {
    if (workspaceKind !== "novel") return;
    function onKeyDown(e: KeyboardEvent) {
      if (
        !isCommandPaletteShortcut({
          key: e.key,
          ctrlKey: e.ctrlKey,
          metaKey: e.metaKey,
          altKey: e.altKey,
          shiftKey: e.shiftKey,
          target: e.target instanceof Element ? e.target : null,
        })
      ) {
        return;
      }
      e.preventDefault();
      setPaletteOpen(true);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [workspaceKind]);

  const projectId = useProjectStore((s) => s.config?.id ?? null);

  const projectName = useProjectStore((s) => s.config?.name ?? null);
  const outline = useProjectStore((s) => s.outline);
  const pageTitle = useMemo(() => {
    const [first, second] = route.segments;
    const nodeId =
      first === "writing" || first === "reading" || first === "outline" || first === "manuscript"
        ? second
        : undefined;
    const node = nodeId !== undefined && outline !== null ? findNode(outline.children, nodeId) : null;
    return documentTitleForRoute({
      segments: route.segments,
      bookName: projectName,
      chapterTitle: node?.title ?? null,
    });
  }, [route, projectName, outline]);
  useEffect(() => {
    if (typeof document !== "undefined") document.title = pageTitle;
  }, [pageTitle]);
  const refreshCloud = useCloudStore((s) => s.refresh);
  const clearCloudStatus = useCloudStore((s) => s.clearStatus);
  useEffect(() => {
    if (projectId === null) {
      clearCloudStatus();
      return;
    }
    void refreshCloud();
  }, [projectId, refreshCloud, clearCloudStatus]);

  return (
    <div className={cn("relative flex h-screen overflow-hidden", isDragging && "select-none")}>
      {!focusMode && (
        <>
          {(!isDesktop || !layout.collapsedSidebar) && (
            <>
              <NavRail
                width={isDesktop ? layout.sidebarWidth : undefined}
                reserveShellToggle={isDesktop}
              />
              {isDesktop && (
                <ResizeHandle
                  label="调整左栏宽度"
                  active={dragSide === "sidebar"}
                  onStart={(clientX) => startResize("sidebar", clientX)}
                  onMove={(clientX) => moveResize("sidebar", clientX)}
                  onEnd={endResize}
                />
              )}
            </>
          )}
        </>
      )}
      <MainPanel
        isDesktop={isDesktop}
        route={route}
        focusMode={focusMode}
        chatOpen={chatOpen}
        sidebarCollapsed={layout.collapsedSidebar}
        chatCollapsed={layout.collapsedChat}
        onToggleChat={() => setChatOpen((v) => !v)}
        onOpenChat={openChat}
      >
        {children}
      </MainPanel>
      {!focusMode && (
        <>
          {isDesktop && chatVisible && (
            <ResizeHandle
              label="调整右栏宽度"
              active={dragSide === "chat"}
              onStart={(clientX) => startResize("chat", clientX)}
              onMove={(clientX) => moveResize("chat", clientX)}
              onEnd={endResize}
            />
          )}
          {(!isDesktop || chatVisible) && (
            <ChatPanel
              open={chatOpen}
              onClose={() => setChatOpen(false)}
              width={isDesktop ? layout.chatWidth : undefined}
              reserveShellToggle={isDesktop}
            />
          )}
        </>
      )}
      {!focusMode && isDesktop && (
        <ShellPanelToggles
          sidebarCollapsed={layout.collapsedSidebar}
          chatCollapsed={layout.collapsedChat}
          onToggleSidebar={() => toggleCollapse("sidebar")}
          onToggleChat={() => toggleCollapse("chat")}
        />
      )}
      {workspaceKind === "novel" && <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />}
      <CloudPullConfirm />
      <CloudConflictDialog />
      <CloudStaleBackupDialog />
      <AboutDialog
        open={about.open}
        onOpenChange={about.setOpen}
        notes={RELEASE_NOTES}
        info={about.info}
        infoError={about.infoError}
      />
      <FeedbackHost />
    </div>
  );
}
