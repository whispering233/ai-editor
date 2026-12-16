import { readLocalRaw, writeLocalRaw } from "../lib/local-pref";
import { useLocalPref } from "./use-local-pref";

const SETTING_DESC_STORAGE_KEY = "ai-editor:setting-desc";

export function parseSettingDescVisible(value: string | null): boolean {
  return value !== "false";
}

function readStored(): boolean {
  return parseSettingDescVisible(readLocalRaw(SETTING_DESC_STORAGE_KEY));
}

function writeStored(visible: boolean): void {
  writeLocalRaw(SETTING_DESC_STORAGE_KEY, String(visible));
}

export function useSettingDescVisible(): [boolean, (visible: boolean) => void] {
  return useLocalPref(readStored, writeStored);
}
