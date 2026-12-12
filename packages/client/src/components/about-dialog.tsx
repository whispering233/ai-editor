import { useState } from "react";
import { CaretRightOutlined, ExportOutlined } from "@ant-design/icons";
import { type ReleaseNoteEntry, releaseNotesPageUrl } from "@whispering233/ai-editor-shared";
import type { AboutInfo } from "../lib/desktop";
import { initiallyExpandedVersion } from "../lib/release-notes";
import { cn } from "../lib/utils";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog";

const NO_HIGHLIGHTS_HINT = "这一版没有面向用户的更新要点，详见完整更新日志。";

const APP_NAME = "AI Editor";

function ReleaseNoteList({ notes, appVersion }: { notes: ReleaseNoteEntry[]; appVersion: string | null }) {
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
        <a
          href={releaseNotesPageUrl()}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 text-xs text-link hover:underline"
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

export { AboutBody };