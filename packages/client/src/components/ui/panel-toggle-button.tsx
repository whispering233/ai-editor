import { Button } from "antd";
import { PanelToggleIcon } from "./panel-toggle-icon";

export interface PanelToggleButtonProps {
  side: "left" | "right";
  collapsed: boolean;
  label: string;
  onToggle: () => void;
}

export function PanelToggleButton({ side, collapsed, label, onToggle }: PanelToggleButtonProps) {
  const text = `${collapsed ? "展开" : "收起"}${label}`;
  return (
    <Button
      color="default" variant="text"
      size="small"
      onClick={onToggle}
      icon={<PanelToggleIcon side={side} />}
      aria-label={text}
      title={text}
      aria-expanded={!collapsed}
    />
  );
}
