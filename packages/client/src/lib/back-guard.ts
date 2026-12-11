// 后退守卫：详情表单 dirty 时按浏览器后退，不再静默丢弃修改（哨兵历史条目机制与 stale 语义见 `docs/ui/DESIGN.md` `outline-page`「未保存守卫」）。
// 纯逻辑 + 注入历史操作 ⇒ 真值表可单测（`back-guard.test.ts`）；接线 = `hooks/use-back-guard.ts`（单源的两半）。

/** 守卫需要的历史操作（`window.history` 的窄化，测试注入假实现） */
export interface BackGuardHistory {
  /** 同 URL pushState 一条哨兵（带状态戳，供 `onSentinel` 识别） */
  pushSentinel(): void;
  /** 当前条目是否就是哨兵——「退一条」只在确认是它时才安全（URL 不变） */
  onSentinel(): boolean;
  /** 当前地址（哨兵挂载时记下，用来区分「退到哨兵」与「fragment 跳转」） */
  currentHref(): string;
  /** 真正后退一条 */
  back(): void;
}

export interface BackGuard {
  /** dirty 变化：变脏挂哨兵（已挂不重复）；变干净撤哨兵（哨兵没有理由继续拦后退） */
  setDirty(dirty: boolean): void;
  /** popstate 到达（同一函数实例直接当事件监听用） */
  handlePopState(): void;
  /** 卸载：撤哨兵并丢弃状态，在途确认落地后也不再动历史 */
  reset(): void;
}

export function createBackGuard(
  history: BackGuardHistory,
  confirmDiscard: () => Promise<boolean>,
): BackGuard {
  let armed = false;
  /** 哨兵条目的 URL（`arm()` 时记下）：只有落回这个 URL 的 popstate 才是「退到哨兵」 */
  let sentinelHref: string | null = null;
  let suppressed = false;
  let pending = false;
  let stale = false;
  let disposed = false;

  /** 挂哨兵；重新挂时清抑制标志（上一条哨兵没等到回声时它会残留） */
  function arm(): void {
    if (disposed || armed) return;
    armed = true;
    suppressed = false;
    sentinelHref = history.currentHref();
    history.pushSentinel();
  }

  /** 撤哨兵：只有「当前条目就是哨兵」时退一条才安全（落点 URL 不变）；
   * 已经不在哨兵上（期间有新导航压栈）就留着，让下一次后退自然消费掉 */
  function disarm(): void {
    if (!armed) return;
    armed = false;
    if (!history.onSentinel()) return;
    suppressed = true; // 这次 back() 的回声不当作后退处理
    history.back();
  }

  return {
    setDirty(dirty) {
      if (!dirty) {
        disarm();
        return;
      }
      arm();
    },
    handlePopState() {
      if (disposed) return;
      if (suppressed) {
        suppressed = false;
        return;
      }
      if (pending) {
        // 浏览器已经真退了一条（hash 与路由都跟着走了）：记下，不再弹第二个框
        stale = true;
        return;
      }
      if (!armed) return; // 没有哨兵：不是我们拦的那次后退（前进 / 守卫未覆盖的历史操作）
      // `navigate()` 走 `location.hash`，Chrome 对 fragment navigation **也派发 popstate**；哨兵是「同 URL」条目 ⇒ 真正的后退落回哨兵时 URL 不变。
      // URL 变了说明这是跳转不是后退：不确认、不消费哨兵、不动历史（旧写法会在这里再问一次 confirmDiscard，叠出第二个确认框）。
      if (sentinelHref !== null && history.currentHref() !== sentinelHref) return;
      armed = false; // 哨兵被这次后退消费掉了
      pending = true;
      void confirmDiscard().then((ok) => {
        pending = false;
        if (disposed) return;
        const wasStale = stale;
        stale = false;
        if (!ok) {
          arm(); // 取消：重新 push 哨兵复位（URL 全程未变；取消路径不受 stale 影响）
          return;
        }
        if (wasStale) return; // 不能再 back()：用户只决定了一次，再退就是退两页
        suppressed = true; // 自己那次 back() 不得再弹框
        history.back();
      });
    },
    reset() {
      disarm(); // 监听已由调用方移除 ⇒ 这次 popstate 没人接，URL 不变
      disposed = true;
    },
  };
}