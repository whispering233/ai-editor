import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { PartialBlock } from "@blocknote/core";
import { zh } from "@blocknote/core/locales";
import { useCreateBlockNote } from "@blocknote/react";
import { BlockNoteView } from "@blocknote/ariakit";
import { blocksToPlainMd, isBlockArray } from "@whispering233/ai-editor-shared";
import { useThemeMode } from "../../hooks/use-theme-mode";
import { toWritingCssVars, useWritingPrefs } from "../../hooks/use-writing-prefs";
import { EditorToolbar, type ToolbarFocus, type ToolbarSave } from "./editor-toolbar";
import { createFindReplaceExtension } from "./find-replace";
import { createGhostTextExtension, type GhostTextHandle } from "./inline-suggestion";
import { createAnnotationMarksExtension, type AnnotationMarksHandle } from "./annotation-marks";
import { createEntityMarksExtension, type EntityHoverPayload, type EntityMarksHandle } from "./entity-marks";
import type { AnchorTarget } from "../../lib/annotation-anchor";
import type { EntityMarkTarget } from "../../lib/entity-highlight";
import { clampQuery, isFindShortcut } from "../../lib/find-replace";
import "@blocknote/ariakit/style.css";
import "./blocknote.css";

export function parseBlockContent(content: string): PartialBlock[] | undefined {
  if (content === "") return undefined;
  try {
    const parsed: unknown = JSON.parse(content);
    return isBlockArray(parsed) && parsed.length > 0 ? (parsed as PartialBlock[]) : undefined;
  } catch {
    return undefined;
  }
}

export interface DocumentEditorApi {
  toMarkdown(content: string): string;
  parseMarkdown(markdown: string): { content: string; roundTripped: string };
  inlineSuggestion: GhostTextHandle;
  annotations: AnnotationMarksHandle;
  entities: EntityMarksHandle;
}

export interface DocumentEditorProps {
  initialContent: string;
  onChange?: (content: string) => void;
  onTextDelta?: (delta: number) => void;
  onReady?: (api: DocumentEditorApi) => void;
  status?: ReactNode;
  focus?: ToolbarFocus;
  save?: ToolbarSave;
  readOnly?: boolean;
  onInlineSuggestionAccepted?: (text: string) => void;
  annotations?: readonly AnchorTarget[];
  onAnnotationClick?: (id: string) => void;
  entities?: readonly EntityMarkTarget[];
  onEntityHover?: (hover: EntityHoverPayload | null) => void;
  onReplaceAll?: () => void;
  replaceDisabled?: boolean;
  onFindOpenChange?: (open: boolean) => void;
}

function plainLength(blocks: unknown): number {
  return blocksToPlainMd(blocks).length;
}

export function DocumentEditor({
  initialContent,
  onChange,
  onTextDelta,
  onReady,
  status,
  focus,
  save,
  readOnly = false,
  onInlineSuggestionAccepted,
  annotations,
  onAnnotationClick,
  entities,
  onEntityHover,
  onReplaceAll,
  replaceDisabled = false,
  onFindOpenChange,
}: DocumentEditorProps) {
  const theme = useThemeMode();
  const { prefs, setPref } = useWritingPrefs();
  const ghost = useMemo(() => createGhostTextExtension(), []);
  const annotationMarks = useMemo(() => createAnnotationMarksExtension(), []);
  const entityMarks = useMemo(() => createEntityMarksExtension(), []);
  const find = useMemo(() => createFindReplaceExtension(), []);
  const [findOpen, setFindOpen] = useState(false);
  const [findFocusSeq, setFindFocusSeq] = useState(0);
  const [findSeed, setFindSeed] = useState("");
  const editor = useCreateBlockNote({
    initialContent: parseBlockContent(initialContent),
    dictionary: zh,
    extensions: [ghost.extension, annotationMarks.extension, entityMarks.extension, find.extension],
  });

  const plainLengthRef = useRef<number | null>(null);
  if (plainLengthRef.current === null && onTextDelta !== undefined) {
    plainLengthRef.current = plainLength(parseBlockContent(initialContent));
  }

  const api = useMemo<DocumentEditorApi>(
    () => ({
      toMarkdown: (content) => {
        const blocks = parseBlockContent(content);
        return blocks === undefined ? "" : editor.blocksToMarkdownLossy(blocks);
      },
      parseMarkdown: (markdown) => {
        const blocks = editor.tryParseMarkdownToBlocks(markdown);
        return { content: JSON.stringify(blocks), roundTripped: editor.blocksToMarkdownLossy(blocks) };
      },
      inlineSuggestion: ghost.handle,
      annotations: annotationMarks.handle,
      entities: entityMarks.handle,
    }),
    [editor, ghost, annotationMarks, entityMarks],
  );
  useEffect(() => {
    onReady?.(api);
  }, [api, onReady]);
  useEffect(
    () => ghost.handle.onAccept((text) => onInlineSuggestionAccepted?.(text)),
    [ghost, onInlineSuggestionAccepted],
  );
  useEffect(() => {
    annotationMarks.handle.set(annotations ?? []);
  }, [annotationMarks, annotations]);
  useEffect(() => {
    if (onAnnotationClick === undefined) return;
    return annotationMarks.handle.onClick(onAnnotationClick);
  }, [annotationMarks, onAnnotationClick]);
  useEffect(() => {
    entityMarks.handle.set(entities ?? []);
  }, [entityMarks, entities]);
  useEffect(() => {
    if (onEntityHover === undefined) return;
    return entityMarks.handle.onHover(onEntityHover);
  }, [entityMarks, onEntityHover]);

  useEffect(() => {
    onFindOpenChange?.(findOpen);
  }, [findOpen, onFindOpenChange]);
  useEffect(() => () => onFindOpenChange?.(false), [onFindOpenChange]);

  function selectionSeed(): string {
    const { from, to } = editor.prosemirrorView.state.selection;
    if (from === to) return "";
    const text = editor.prosemirrorView.state.doc.textBetween(from, to, "\n");
    return text.includes("\n") ? "" : clampQuery(text);
  }

  const openFind = useCallback(() => {
    setFindSeed(selectionSeed());
    setFindOpen(true);
    setFindFocusSeq((seq) => seq + 1);
  }, [editor]);

  const closeFind = useCallback(() => {
    setFindOpen(false);
    editor.prosemirrorView.focus();
  }, [editor]);

  useEffect(() => {
    if (readOnly) return;
    function onKeyDown(event: KeyboardEvent): void {
      if (event.isComposing) return;
      const target = event.target instanceof Element ? event.target : null;
      if (!isFindShortcut({
        key: event.key,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        altKey: event.altKey,
        shiftKey: event.shiftKey,
        target,
      })) {
        return;
      }
      event.preventDefault();
      openFind();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [readOnly, openFind]);

  useEffect(() => {
    if (!findOpen) return;
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key !== "Escape") return;
      event.preventDefault();
      closeFind();
    }
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [findOpen, closeFind]);

  return (
    <BlockNoteView
      editor={editor}
      theme={theme}
      editable={!readOnly}
      style={toWritingCssVars(prefs)}
      data-writing-paper={prefs.paperTexture}
      data-writing-indent={prefs.indent ? "on" : "off"}
      onChange={(next) => {
        if (onTextDelta !== undefined && plainLengthRef.current !== null) {
          const length = plainLength(next.document);
          const delta = length - plainLengthRef.current;
          plainLengthRef.current = length;
          if (delta !== 0) onTextDelta(delta);
        }
        onChange?.(JSON.stringify(next.document));
      }}
    >
      {!readOnly && (
        <EditorToolbar
          prefs={prefs}
          setPref={setPref}
          status={status}
          focus={focus}
          save={save}
          find={{
            handle: find.handle,
            open: findOpen,
            focusSeq: findFocusSeq,
            initialQuery: findSeed,
            onReplacedAll: onReplaceAll,
            replaceDisabled,
            onOpen: openFind,
            onClose: closeFind,
          }}
        />
      )}
    </BlockNoteView>
  );
}
