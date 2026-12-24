import { useEffect, useRef, type CSSProperties, type Ref } from "react";
import {
  copyBlockRuns,
  type CopyCharStatus,
  type CopySessionState,
  type CopyTranscriptBlock,
  type CopyTranscriptData,
} from "../../lib/copying";
import { toWritingCssVars, type WritingPrefs } from "../../hooks/use-writing-prefs";

export const COPY_CHAR_STATUS_CLASS: Record<CopyCharStatus, string> = {
  pending: "text-muted-foreground opacity-40",
  correct: "text-foreground",
  current:
    "text-muted-foreground/40 underline decoration-primary decoration-2 underline-offset-4",
  wrong: "text-error-text",
};

function BlockContent({
  block,
  chars,
  state,
  currentRef,
}: {
  block: CopyTranscriptBlock;
  chars: readonly string[];
  state: CopySessionState;
  currentRef: Ref<HTMLSpanElement>;
}) {
  const runs = copyBlockRuns(block, chars, state);
  return (
    <>
      {runs.map((run, index) => {
        if (run.status === "plain") return <span key={index}>{run.text}</span>;
        return (
          <span
            key={index}
            ref={run.status === "current" ? currentRef : undefined}
            className={COPY_CHAR_STATUS_CLASS[run.status]}
          >
            {run.text}
          </span>
        );
      })}
    </>
  );
}

function scrollCurrentIntoView(container: HTMLElement, marker: HTMLElement | null): void {
  if (marker === null) return;
  const top = marker.offsetTop;
  const bottom = top + marker.offsetHeight;
  const viewTop = container.scrollTop;
  const viewBottom = viewTop + container.clientHeight;
  if (top < viewTop) {
    container.scrollTop = Math.max(0, top);
    return;
  }
  if (bottom > viewBottom) {
    container.scrollTop = Math.max(0, bottom - container.clientHeight);
  }
}

export interface CopyTranscriptProps {
  transcript: CopyTranscriptData;
  state: CopySessionState;
  writingPrefs: WritingPrefs;
}

export function CopyTranscript({ transcript, state, writingPrefs }: CopyTranscriptProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const currentRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const container = scrollRef.current;
    if (container === null) return;
    if (state.pos === 0) {
      container.scrollTop = 0;
      return;
    }
    scrollCurrentIntoView(container, currentRef.current);
  }, [state.pos, transcript]);

  const panelStyle: CSSProperties = {
    ...toWritingCssVars(writingPrefs),
    backgroundColor: "var(--paper-bg, var(--background))",
  };
  const textStyle: CSSProperties = {
    fontFamily: "var(--writing-font)",
    fontSize: "var(--writing-font-size)",
    lineHeight: "var(--writing-line-height)",
  };

  return (
    <div
      role="region"
      aria-label="抄写范文"
      className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-lg border border-border"
      style={panelStyle}
    >
      <div className="caption-text text-xs text-muted-foreground px-4 pt-3 pb-1">范文</div>
      <div
        ref={scrollRef}
        className="relative min-h-0 flex-1 overflow-y-auto px-4 pt-1 pb-4 select-none"
      >
        <div
          className="flex flex-col gap-0.5 whitespace-pre-wrap break-words"
          style={textStyle}
        >
          {transcript.blocks.map((block, blockIndex) => (
            <div key={blockIndex} className="whitespace-pre-wrap break-words">
              {block.cells.length === 0 ? (
                "\u00a0"
              ) : (
                <BlockContent
                  block={block}
                  chars={transcript.chars}
                  state={state}
                  currentRef={currentRef}
                />
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
