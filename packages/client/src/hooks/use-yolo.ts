import { useState } from "react";

const YOLO_STORAGE_KEY = "ai-editor:yolo";

export function parseYoloPreference(value: string | null): boolean {
  return value === "true";
}

export function readYoloPreference(): boolean {
  try {
    return parseYoloPreference(window.localStorage.getItem(YOLO_STORAGE_KEY));
  } catch {
    return false;
  }
}

function writeYoloPreference(enabled: boolean): void {
  try {
    window.localStorage.setItem(YOLO_STORAGE_KEY, String(enabled));
  } catch (error) {
    void error;
  }
}

export function useYoloPreference(): [boolean, (enabled: boolean) => void] {
  const [enabled, setEnabled] = useState(readYoloPreference);
  return [
    enabled,
    (next) => {
      setEnabled(next);
      writeYoloPreference(next);
    },
  ];
}
