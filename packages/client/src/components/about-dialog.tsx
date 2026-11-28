// 「帮助 → 关于」（契约 = `docs/ui/DESIGN.md` `about-dialog`、`docs/design/50-desktop.md` §4.2）
//
// 入口只有一条：桌面菜单「帮助 → 关于」→ 主进程推送 → `use-about-request` 置 open（浏览器形态没有入口）。
// 内容两半来源不同，**不要合并**：
// - 更新要点 = 构建期注入（`lib/release-notes.ts`，来自仓库根 CHANGELOG）；
// - 版本号与环境块 = preload `getAboutInfo()`（主进程 `app.getVersion()` / `process.versions`）。
//
// 测试形态照 `export-book-dialog` 的先例拆两半：`AboutBody` 是纯内容体（SSR 可渲染），
// `AboutDialog` 只是弹窗外壳（`createPortal` 在 SSR 下不渲染）。
import { useState } from "react";
import { CaretRightOutlined, ExportOutlined } from "@ant-design/icons";
import { type ReleaseNoteEntry, releaseNotesPageUrl } from "@whispering233/ai-editor-shared";
import type { AboutInfo } from "../lib/desktop";
import { initiallyExpandedVersion } from "../lib/release-notes";
import { cn } from "../lib/utils";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog";

/** 缺 `### Highlights` 的版本显示这一行（`50-desktop.md` §4.2 / `CHANGELOG.md` 头部；不回落工程向正文） */
const NO_HIGHLIGHTS_HINT = "这一版没有面向用户的更新要点，详见完整更新日志。";

const APP_NAME = "AI Editor";

/** 更新要点列表：单开（手风琴），默认展开当前已装版本，其余折叠 */
function ReleaseNoteList({ notes, appVersion }: { notes: ReleaseNoteEntry[]; appVersion: string | null }) {
  // `undefined` = 用户还没点过（听默认）；`null` = 用户把展开项收起来了；字符串 = 用户指定的版本
  const [touched, setTouched] = useState<string | null>();
  const defaultVersion = initiallyExpandedVersion(notes, appVersion);
  const expandedVersion = touched === undefined ? defaultVersion : touched;

  if (notes.length === 0) return <p className="text-xs text-muted-foreground">这个版本没有内附更新要点。</p>;

  return (
    <ul className="flex flex-col">
      {notes.map((entry) => {
        const expanded = entry.version === expandedVersion;
        return (
          <li key={entry.version} className="border-b border-border last:border-b-0">
            <button
              type="button"
              aria-expanded={expanded}
              // 版本头：`vX · 日期`（历史段没有日期时不显示那个分割点）
              className="flex w-full items-center gap-2 py-2 text-left text-sm"
              onClick={() => setTouched(expanded ? null : entry.version)}
            >
              <CaretRightOutlined
                aria-hidden
                className={cn("text-xs text-muted-foreground transition-transform", expanded && "rotate-90")}
              />
              <span>
                v{entry.version}
                {entry.date === "" ? "" : ` · ${entry.date}`}
              </span>
            </button>
            {expanded && (
              <div className="pb-2 pl-6">
                {entry.highlights.length === 0 ? (
                  <p className="text-xs text-muted-foreground">{NO_HIGHLIGHTS_HINT}</p>
                ) : (
                  <ul className="flex list-disc flex-col gap-1 pl-4 text-sm">
                    {entry.highlights.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** 桌面环境块：排障时要问的三件事（运行时版本 / 书库位置 / 日志），读失败单独说一句 */
function EnvironmentBlock({ info, infoError }: { info: AboutInfo | null; infoError: string | null }) {
  const rows: { label: string; value: string }[] =
    info === null
      ? []
      : [
          { label: "Electron", value: info.electron },
          { label: "Chromium", value: info.chromium },
          { label: "Node", value: info.node },
          { label: "书库位置", value: info.libraryRoot },
          { label: "日志", value: info.logFile },
        ];
  // 缺失的版本字段给的是空串 ⇒ 整行不渲染（不显示 `Electron` 后面空着这种东西）
  const visible = rows.filter((row) => row.value !== "");

  return (
    <div className="flex flex-col gap-1">
      {visible.length > 0 && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs text-muted-foreground">
          {visible.map((row) => (
            <div key={row.label} className="contents">
              <dt>{row.label}</dt>
              <dd className="truncate" title={row.value}>
                {row.value}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {infoError !== null && <p className="text-xs text-error-text">环境信息读取失败：{infoError}</p>}
    </div>
  );
}

function AboutBody({ notes, info, infoError }: { notes: ReleaseNoteEntry[]; info: AboutInfo | null; infoError: string | null }) {
  return (
    <>
      <DialogHeader>
        <DialogTitle>关于 {APP_NAME}</DialogTitle>
      </DialogHeader>

      <div className="flex flex-col gap-1">
        <p className="text-sm">{info === null ? APP_NAME : `${APP_NAME} v${info.appVersion}`}</p>
        <p className="text-xs text-muted-foreground">写作与 AI 协作的本地工作台。</p>
      </div>

      <div className="flex flex-col gap-2">
        <h3 className="text-xs text-muted-foreground">最近更新</h3>
        <ReleaseNoteList notes={notes} appVersion={info?.appVersion ?? null} />
      </div>

      <EnvironmentBlock info={info} infoError={infoError} />

      <DialogFooter>
        {/* 外链交给主进程 `openExternal`（`50-desktop.md` §4「外链与导航」）；用 inline-link 形态，不是蓝色正文链接 */}
        <a
          href={releaseNotesPageUrl()}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
        >
          完整更新日志
          <ExportOutlined aria-hidden className="text-xs" />
        </a>
      </DialogFooter>
    </>
  );
}

export function AboutDialog({
  open,
  onOpenChange,
  notes,
  info,
  infoError,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  notes: ReleaseNoteEntry[];
  info: AboutInfo | null;
  infoError: string | null;
}) {
  if (!open) return null;
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent width="2xl">
        <AboutBody notes={notes} info={info} infoError={infoError} />
      </DialogContent>
    </Dialog>
  );
}

/** 内容体单独导出：SSR 走查只渲染它（弹窗外壳走 portal，`ui/dialog.test.tsx` 有同一条口径） */
export { AboutBody };