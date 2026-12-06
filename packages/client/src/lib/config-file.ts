// 配置文本表单的快照守卫（models.json / settings.json 共用）
//
// 背景：两个文件各有「表单」与「JSON 编辑器」两个写入口，读同一份文件；表单只持挂载时快照，
// 直接用旧快照整份回写会静默抹掉编辑器的改动（settings.json 没有 .bak）。
// 口径：保存前再读一次当前原文、**逐字比较**——服务端 `saveConfigFile` 原样落盘，不引入
// mtime / ETag 第二套真相；不一致就中止并指路「重新读取」。
export const CONFIG_STALE_MESSAGE = "文件已被其他入口修改，请先点「重新读取」再保存";

/** 挂载时读到的原文与此刻盘上的原文是否已不同 */
export function configFileChanged(loadedText: string, currentText: string): boolean {
  return loadedText !== currentText;
}
