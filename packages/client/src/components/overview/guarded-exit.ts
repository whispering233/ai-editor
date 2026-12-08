// 概览页的页内出口（继续写作 / 去写作 / 阅读进度链接 / 最近会话行）都要先过一次离开确认：
// 故事卡有未保存草稿时不能静默丢弃。
//
// 走模块级 `confirmLeave()`（而不是各组件自己弹框）——它与左栏导航 / 浏览器后退共享同一个在途槽
// （`lib/leave-guard.ts`），同一时刻只会弹一个确认框。守卫的注册者是持有草稿的 `StoryCard`。
import { confirmLeave } from "@/lib/leave-guard";

/** 先确认（有脏草稿时才真的问），通过后执行动作；用户取消则什么都不做 */
export function leaveAfterConfirm(run: () => void): void {
  void confirmLeave().then((ok) => {
    if (ok) run();
  });
}
