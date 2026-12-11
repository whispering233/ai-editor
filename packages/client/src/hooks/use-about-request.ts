// 菜单「帮助 → 关于」的订阅（打开通道 / 不做项见 `docs/design/50-desktop.md` §4.2；环境块与读取失败的口径见 `docs/ui/DESIGN.md` `about-dialog`）。
// 两件事分开：**打开**由主进程推送驱动（`onOpenAbout`，浏览器形态没有这条通道 ⇒ 永不打开）；**环境数据**每次打开读一次（`getAboutInfo`）——值在运行中不会变，一次 invoke 比挂听器便宜。
// 读失败不得静默：环境块是排障面，静默当作「没有这一块」会让用户报障时恰好缺的就是这些版本号。
import { useEffect, useState } from "react";
import { desktopBridge, type AboutInfo } from "../lib/desktop";

export interface AboutRequest {
  open: boolean;
  setOpen: (open: boolean) => void;
  /** 环境数据（未读到 / 非桌面形态为 null） */
  info: AboutInfo | null;
  /** 读取失败的原因（给内容体显示一行提示；成功后恒 null） */
  infoError: string | null;
}

export function useAboutRequest(): AboutRequest {
  const [open, setOpen] = useState(false);
  const [info, setInfo] = useState<AboutInfo | null>(null);
  const [infoError, setInfoError] = useState<string | null>(null);

  useEffect(() => {
    const bridge = desktopBridge();
    if (bridge === null) return;
    return bridge.onOpenAbout(() => setOpen(true));
  }, []);

  useEffect(() => {
    if (!open) return;
    const bridge = desktopBridge();
    if (bridge === null) return;
    let alive = true;
    void bridge
      .getAboutInfo()
      .then((next) => {
        if (!alive) return;
        setInfo(next);
        setInfoError(null);
      })
      .catch((err: unknown) => {
        if (!alive) return;
        setInfoError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      alive = false;
    };
  }, [open]);

  return { open, setOpen, info, infoError };
}