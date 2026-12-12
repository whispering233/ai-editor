import { useState } from "react";

const SETTING_DESC_STORAGE_KEY = "ai-editor:setting-desc";

export function parseSettingDescVisible(value: string | null): boolean {
  return value !== "false";
}

function readStored(): boolean {
  try {
    return parseSettingDescVisible(window.localStorage.getItem(SETTING_DESC_STORAGE_KEY));
  } catch {
    return true;
  }
}

function writeStored(visible: boolean): void {
  try {
    window.localStorage.setItem(SETTING_DESC_STORAGE_KEY, String(visible));
  } catch (error) {
    void error;
  }
}

export function useSettingDescVisible(): [boolean, (visible: boolean) => void] {
  const [visible, setVisible] = useState<boolean>(readStored);
  return [
    visible,
    (next) => {
      setVisible(next);
      writeStored(next);
    },
  ];
}
