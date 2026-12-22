import {
  useEffect,
  useRef,
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent,
  type Ref,
} from "react";
import {
  copyBlockRuns,
  type CopyCharStatus,
  type CopySessionState,
  type CopyTranscriptBlock,
  type CopyTranscriptData,
} from "../../lib/copying";
import {
  INITIAL_COPY_INPUT_POLICY,
  clearCopyCompositionSuppression,
  copyCompositionEnd,
  copyCompositionStart,
  copyInputEvent,
  copyKeyDownEvent,
  isBlockedCopyInputType,
  type CopyInputPolicy,
} from "../../lib/copying-input";
import { toWritingCssVars, type WritingPrefs } from "../../hooks/use-writing-prefs";

export const COPY_CHAR_STATUS_CLASS: Record<CopyCharStatus, string> = {
  pending: "text-muted-foreground opacity-40",
  correct: "text-foreground",
  current:
    "rounded-sm bg-accent text-muted-foreground underline decoration-primary decoration-2 underline-offset-4",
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

export interface CopyTranscriptProps {
  transcript: CopyTranscriptData;
  state: CopySessionState;
  writingPrefs: WritingPrefs;
  onType: (text: string) => void;
  onBackspace: () => void;
}

export function CopyTranscript({
  transcript,
  state,
  writingPrefs,
  onType,
  onBackspace,
}: CopyTranscriptProps) {
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const currentRef = useRef<HTMLSpanElement>(null);
  const policyRef = useRef<CopyInputPolicy>(INITIAL_COPY_INPUT_POLICY);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const input = inputRef.current;
    const marker = currentRef.current;
    if (input !== null && marker !== null) {
      input.style.left = `${marker.offsetLeft}px`;
      input.style.top = `${marker.offsetTop}px`;
    }
    if (marker !== null && typeof marker.scrollIntoView === "function") {
      marker.scrollIntoView({ block: "nearest" });
    }
  }, [state.pos]);

  function handleBeforeInput(event: FormEvent<HTMLTextAreaElement>): void {
    const native = event.nativeEvent as InputEvent;
    if (isBlockedCopyInputType(native.inputType ?? "")) event.preventDefault();
  }

  function handleInput(event: FormEvent<HTMLTextAreaElement>): void {
    const target = event.currentTarget;
    const native = event.nativeEvent as InputEvent;
    const wasComposing = policyRef.current.composing || native.isComposing === true;
    const result = copyInputEvent(policyRef.current, {
      inputType: native.inputType ?? "",
      data: native.data ?? target.value ?? null,
      isComposing: native.isComposing === true,
    });
    policyRef.current = result.policy;
    if (result.action.kind === "type") onType(result.action.text);
    if (result.action.kind === "backspace") onBackspace();
    if (!policyRef.current.composing && !wasComposing) target.value = "";
  }

  function handleCompositionStart(): void {
    policyRef.current = copyCompositionStart();
  }

  function handleCompositionEnd(event: FormEvent<HTMLTextAreaElement>): void {
    const target = event.currentTarget;
    const data = (event.nativeEvent as CompositionEvent).data ?? target.value ?? "";
    const result = copyCompositionEnd(data);
    policyRef.current = result.policy;
    if (result.action.kind === "type") onType(result.action.text);
    target.value = "";
    setTimeout(() => {
      policyRef.current = clearCopyCompositionSuppression(policyRef.current);
    }, 0);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>): void {
    const native = event.nativeEvent;
    const result = copyKeyDownEvent(policyRef.current, {
      key: event.key,
      isComposing: native.isComposing === true,
      ctrlKey: event.ctrlKey,
      metaKey: event.metaKey,
      altKey: event.altKey,
    });
    policyRef.current = result.policy;
    if (result.action.kind === "backspace") {
      event.preventDefault();
      onBackspace();
      event.currentTarget.value = "";
    }
  }

  const surfaceStyle: CSSProperties = {
    ...toWritingCssVars(writingPrefs),
    backgroundColor: "var(--paper-bg, var(--background))",
    fontFamily: "var(--writing-font)",
    fontSize: "var(--writing-font-size)",
    lineHeight: "var(--writing-line-height)",
  };

  return (
    <div
      className="relative select-none rounded-lg border border-border p-4 whitespace-pre-wrap break-words"
      style={surfaceStyle}
      onClick={() => inputRef.current?.focus()}
      onPaste={(event) => event.preventDefault()}
      onDrop={(event) => event.preventDefault()}
    >
      <div className="flex min-h-0 flex-col gap-0.5">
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
      <textarea
        ref={inputRef}
        aria-label="抄写输入"
        tabIndex={-1}
        rows={1}
        autoComplete="off"
        spellCheck={false}
        className="pointer-events-none absolute h-px w-px resize-none border-0 bg-transparent p-0 opacity-0"
        style={{ left: 0, top: 0 }}
        onBeforeInput={handleBeforeInput}
        onInput={handleInput}
        onCompositionStart={handleCompositionStart}
        onCompositionEnd={handleCompositionEnd}
        onKeyDown={handleKeyDown}
        onPaste={(event) => event.preventDefault()}
        onDrop={(event) => event.preventDefault()}
      />
    </div>
  );
}
