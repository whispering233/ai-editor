// 普通左键判定（导航守卫的判据单源，2026-12）
//
// 需要「先确认再跳转」的可点元素，一律只在**普通左键**上拦：
// - 修饰键 / 中键 = 用户明确要开新标签页，交给浏览器原生行为（不 preventDefault、也不弹确认）；
// - 非主键（中键 / 右键）同理。
//
// 判定只读事件上的五个字段，不依赖 DOM：单测直接喂真值表（仓内无 jsdom）。
// 调用点：`EntityDetail` 的层级引用 chip、`SettingWorkbench` 的窄屏返回条、
// `OutlineDetail` 的「写正文」外链、`NavRail` 的书架 logo——新增守卫跳转一律走这里，不再手写五字段判定。
export interface PlainLeftClickEvent {
  button: number;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

/** 是否普通左键（button === 0 且无任何修饰键） */
export function isPlainLeftClick(event: PlainLeftClickEvent): boolean {
  return (
    event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey
  );
}