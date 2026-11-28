// 「新版本已下载」原生对话框的按钮契约（`docs/design/50-desktop.md` §5.2「手动路径反馈 / 安装时机」）。
//
// 纯模块（零 electron 依赖，先例 = `quit-sequence.ts`）：按钮表与「索引 → 动作」都在这里，
// `updater.ts` 只负责弹框与执行。这样两条容易搞错的口径可单测：
// - **默认按钮与 Esc 都是「稍后」**（安装时机由用户决定，不在退出时静默替换——上游 #7807）；
// - 第三枚「查看更新说明」是**只读动作**，不安装、不改变下载状态（看完再点「检查更新…」会走缓存秒回并重弹）。
export const UPDATE_PROMPT_BUTTONS = ["立即重启安装", "查看更新说明", "稍后"] as const;

export type UpdatePromptAction = "install" | "notes" | "later";

/** 「稍后」恒在末位 ⇒ 默认按钮与 Esc 都指向它（顺序改了这里跟着 `UPDATE_PROMPT_BUTTONS` 走） */
export const UPDATE_PROMPT_DEFAULT_INDEX = UPDATE_PROMPT_BUTTONS.length - 1;

/**
 * 按钮索引 → 动作。越界 / 非整数一律按「稍后」处理：对话框被系统吞掉或返回意外值时，
 * 宁可什么都不做，也不能自动安装（安装会替换正在运行的程序文件）。
 */
export function updatePromptAction(buttonIndex: number): UpdatePromptAction {
  switch (buttonIndex) {
    case 0:
      return "install";
    case 1:
      return "notes";
    default:
      return "later";
  }
}