// 剪贴板写入的唯一实现（2026-12）
//
// 只回答「写成功没有」；toast 的文案与 key 由调用点决定（调试页复制 / 聊天复制 / 未来入口各有自己的 key）。
// 不抛错：`navigator.clipboard` 在非安全上下文 / 权限被拒 / 测试环境都可能缺失或被拒，
// 调用点只需要一个布尔来决定成功或失败提示。
export async function copyText(text: string): Promise<boolean> {
  const clipboard = globalThis.navigator?.clipboard;
  if (clipboard === undefined) return false;
  try {
    await clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
