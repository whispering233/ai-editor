// 普通左键判定（导航守卫的判据单源）：需要「先确认再跳转」的可点元素一律只在**普通左键**上拦——
// 修饰键 / 中键 / 右键 = 用户明确要开新标签页，交给浏览器原生行为（不 preventDefault、也不弹确认）。
// 新增守卫跳转一律走这里，不再手写五字段判定；纯函数，单测喂真值表（仓内无 jsdom）。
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