import type { ReactNode } from "react";
import { Button } from "antd";
import { ReloadOutlined } from "@ant-design/icons";

export function SettingsCardActions({ reloadDisabled, onClick, children }: { reloadDisabled?: boolean; onClick(): void; children: ReactNode }) {
  return (
    <div className="flex items-center gap-1">
      <Button color="default" variant="text" size="small" icon={<ReloadOutlined />} aria-label="重新读取" title="重新读取" disabled={reloadDisabled} onClick={onClick} />
      {children}
    </div>
  );
}
