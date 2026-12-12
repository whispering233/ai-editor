export const CONFIG_STALE_MESSAGE = "文件已被其他入口修改，请先点「重新读取」再保存";

export function configFileChanged(loadedText: string, currentText: string): boolean {
  return loadedText !== currentText;
}
