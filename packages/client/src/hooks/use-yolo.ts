import { readLocalRaw, writeLocalRaw } from "../lib/local-pref";
import { useLocalPref } from "./use-local-pref";

const YOLO_STORAGE_KEY = "ai-editor:yolo";

export function parseYoloPreference(value: string | null): boolean {
  return value === "true";
}

export function readYoloPreference(): boolean {
  return parseYoloPreference(readLocalRaw(YOLO_STORAGE_KEY));
}

function writeYoloPreference(enabled: boolean): void {
  writeLocalRaw(YOLO_STORAGE_KEY, String(enabled));
}

export function useYoloPreference(): [boolean, (enabled: boolean) => void] {
  return useLocalPref(readYoloPreference, writeYoloPreference);
}
