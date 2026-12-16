import { useEffect } from "react";
import { Popover as AntdPopover, type PopoverProps } from "antd";

function modalOpen(): boolean {
  for (const el of document.querySelectorAll<HTMLElement>(".ant-modal-wrap")) {
    if (el.checkVisibility()) return true;
  }
  return false;
}

export function Popover(props: PopoverProps) {
  const { open, onOpenChange } = props;
  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape" || modalOpen()) return;
      onOpenChange?.(false);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);
  return <AntdPopover trigger="click" {...props} />;
}
