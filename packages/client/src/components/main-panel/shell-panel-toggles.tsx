import { PanelToggleButton } from "../ui/panel-toggle-button";

export interface ShellPanelTogglesProps {
  sidebarCollapsed: boolean;
  chatCollapsed: boolean;
  onToggleSidebar: () => void;
  onToggleChat: () => void;
}

export function ShellPanelToggles({
  sidebarCollapsed,
  chatCollapsed,
  onToggleSidebar,
  onToggleChat,
}: ShellPanelTogglesProps) {
  return (
    <>
      <div className="absolute left-4 top-3">
        <PanelToggleButton
          side="left"
          collapsed={sidebarCollapsed}
          label="左栏"
          onToggle={onToggleSidebar}
        />
      </div>
      <div className="absolute right-4 top-3">
        <PanelToggleButton
          side="right"
          collapsed={chatCollapsed}
          label="右栏"
          onToggle={onToggleChat}
        />
      </div>
    </>
  );
}
