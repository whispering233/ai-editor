// 配置文本表单的快照守卫（models.json / settings.json / search.json / 四槽位原始编辑器共用）
//
// 背景：每份文件都可能有多个写入口（表单、单字段表单、JSON 编辑器），读同一份文件；任一入口只持
// 挂载时快照，直接用旧快照整份回写会静默抹掉别处的改动（settings.json 没有 .bak）。
// 口径：保存前再读一次当前原文、**逐字比较**——服务端 `saveConfigFile` 原样落盘，不引入
// mtime / ETag 第二套真相；不一致就中止并指路「重新读取」。
export const CONFIG_STALE_MESSAGE = "文件已被其他入口修改，请先点「重新读取」再保存";

/** 挂载时读到的原文与此刻盘上的原文是否已不同 */
export function configFileChanged(loadedText: string, currentText: string): boolean {
  return loadedText !== currentText;
}
