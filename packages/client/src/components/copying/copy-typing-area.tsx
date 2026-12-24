import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type CompositionEvent as ReactCompositionEvent,
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type SyntheticEvent,
} from "react";
import { Input, type GetRef } from "antd";
import {
  copyTypedText,
  type CopySessionState,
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

type CopyTextAreaRef = GetRef<typeof Input.TextArea>;

const TEXTAREA_STYLE: CSSProperties = {
  display: "block",
  width: "100%",
  height: "100%",
  resize: "none",
  backgroundColor: "transparent",
  border: 0,
  boxShadow: "none",
  outline: "none",
  padding: "4px 16px 16px",
  fontFamily: "var(--writing-font)",
  fontSize: "var(--writing-font-size)",
  lineHeight: "var(--writing-line-height)",
  color: "inherit",
  overflowY: "auto",
};

function moveCaretToEnd(input: HTMLTextAreaElement): void {
  const end = input.value.length;
  if (input.selectionStart !== end || input.selectionEnd !== end) {
    input.setSelectionRange(end, end);
  }
  input.scrollTop = input.scrollHeight;
}

export interface CopyTypingAreaProps {
  transcript: CopyTranscriptData;
  state: CopySessionState;
  writingPrefs: WritingPrefs;
  onType: (text: string) => CopySessionState | null;
  onBackspace: () => CopySessionState | null;
}

export function CopyTypingArea({
  transcript,
  state,
  writingPrefs,
  onType,
  onBackspace,
}: CopyTypingAreaProps) {
  const inputRef = useRef<CopyTextAreaRef | null>(null);
  const policyRef = useRef<CopyInputPolicy>(INITIAL_COPY_INPUT_POLICY);
  const stateRef = useRef(state);
  const suppressionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const derived = copyTypedText(state, transcript.chars);
  const [display, setDisplay] = useState(derived);
  stateRef.current = state;

  function nativeInput(): HTMLTextAreaElement | null {
    return inputRef.current?.resizableTextArea?.textArea ?? null;
  }

  function writeDerived(nextState: CopySessionState): void {
    stateRef.current = nextState;
    const text = copyTypedText(nextState, transcript.chars);
    setDisplay(text);
    const input = nativeInput();
    if (input === null) return;
    if (input.value !== text) input.value = text;
    moveCaretToEnd(input);
  }

  function releaseCompositionSuppression(): void {
    if (suppressionTimerRef.current !== null) clearTimeout(suppressionTimerRef.current);
    suppressionTimerRef.current = setTimeout(() => {
      suppressionTimerRef.current = null;
      policyRef.current = clearCopyCompositionSuppression(policyRef.current);
    }, 0);
  }

  useEffect(() => {
    setDisplay(derived);
    const input = nativeInput();
    if (input === null) return;
    if (input.value !== derived) input.value = derived;
    moveCaretToEnd(input);
  }, [derived]);

  useEffect(() => {
    const input = nativeInput();
    if (input === null) return;
    input.focus({ preventScroll: true });
    moveCaretToEnd(input);
  }, []);

  useEffect(() => {
    return () => {
      if (suppressionTimerRef.current !== null) clearTimeout(suppressionTimerRef.current);
    };
  }, []);

  function handleBeforeInput(event: FormEvent<HTMLTextAreaElement>): void {
    const native = event.nativeEvent as InputEvent;
    if (policyRef.current.composing || native.isComposing === true) return;
    if (isBlockedCopyInputType(native.inputType ?? "")) event.preventDefault();
  }

  function handleChange(event: ChangeEvent<HTMLTextAreaElement>): void {
    const native = event.nativeEvent as InputEvent & { isComposing?: boolean };
    const eventType = typeof native.type === "string" ? native.type : "";
    const inputType = typeof native.inputType === "string" ? native.inputType : "";
    const composing =
      policyRef.current.composing ||
      native.isComposing === true ||
      eventType === "compositionend" ||
      inputType === "insertCompositionText";
    if (composing) {
      setDisplay(event.target.value);
      return;
    }
    const result = copyInputEvent(policyRef.current, {
      inputType,
      data: typeof native.data === "string" ? native.data : null,
      isComposing: false,
    });
    policyRef.current = result.policy;
    if (result.action.kind === "type") {
      writeDerived(onType(result.action.text) ?? stateRef.current);
      return;
    }
    writeDerived(stateRef.current);
  }

  function handleCompositionStart(): void {
    policyRef.current = copyCompositionStart();
  }

  function handleCompositionEnd(event: ReactCompositionEvent<HTMLTextAreaElement>): void {
    const data = typeof event.data === "string" ? event.data : "";
    const result = copyCompositionEnd(data);
    policyRef.current = result.policy;
    if (result.action.kind === "type") {
      writeDerived(onType(result.action.text) ?? stateRef.current);
    } else {
      writeDerived(stateRef.current);
    }
    releaseCompositionSuppression();
  }

  function handleKeyDown(event: ReactKeyboardEvent<HTMLTextAreaElement>): void {
    const native = event.nativeEvent;
    const result = copyKeyDownEvent(policyRef.current, {
      key: event.key,
      isComposing: native.isComposing === true,
      keyCode: native.keyCode,
      ctrlKey: event.ctrlKey,
      metaKey: event.metaKey,
      altKey: event.altKey,
      shiftKey: event.shiftKey,
    });
    policyRef.current = result.policy;
    if (result.action.kind === "backspace") {
      event.preventDefault();
      writeDerived(onBackspace() ?? stateRef.current);
      return;
    }
    if (result.action.kind === "block") {
      event.preventDefault();
    }
  }

  function handleFocus(): void {
    if (policyRef.current.composing) return;
    const input = nativeInput();
    if (input === null) return;
    moveCaretToEnd(input);
  }

  function handleMouseDown(event: ReactMouseEvent<HTMLTextAreaElement>): void {
    if (event.button !== 0) return;
    event.preventDefault();
    const input = nativeInput();
    if (input === null) return;
    input.focus({ preventScroll: true });
    if (!policyRef.current.composing) moveCaretToEnd(input);
  }

  function handleMouseUp(event: ReactMouseEvent<HTMLTextAreaElement>): void {
    if (event.button !== 0 || policyRef.current.composing) return;
    event.preventDefault();
    const input = nativeInput();
    if (input === null) return;
    moveCaretToEnd(input);
  }

  function handleSelect(event: SyntheticEvent<HTMLTextAreaElement>): void {
    if (policyRef.current.composing) return;
    const input = event.currentTarget;
    const end = input.value.length;
    if (input.selectionStart !== end || input.selectionEnd !== end) {
      input.setSelectionRange(end, end);
    }
  }

  const panelStyle: CSSProperties = {
    ...toWritingCssVars(writingPrefs),
    backgroundColor: "var(--paper-bg, var(--background))",
  };

  return (
    <div
      className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-lg border border-border"
      style={panelStyle}
    >
      <div className="caption-text text-xs text-muted-foreground px-4 pt-3 pb-1">打字区</div>
      <div className="relative min-h-0 flex-1">
        <Input.TextArea
          ref={inputRef}
          variant="borderless"
          value={display}
          aria-label="抄写输入"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          style={TEXTAREA_STYLE}
          onChange={handleChange}
          onBeforeInput={handleBeforeInput}
          onCompositionStart={handleCompositionStart}
          onCompositionEnd={handleCompositionEnd}
          onKeyDown={handleKeyDown}
          onFocus={handleFocus}
          onMouseDown={handleMouseDown}
          onMouseUp={handleMouseUp}
          onDoubleClick={(event) => event.preventDefault()}
          onSelect={handleSelect}
          onPaste={(event) => event.preventDefault()}
          onCut={(event) => event.preventDefault()}
          onDrop={(event) => event.preventDefault()}
        />
      </div>
    </div>
  );
}
