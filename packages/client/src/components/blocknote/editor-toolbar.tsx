import { useState, type ReactNode } from "react";
import {
  FontSizeOutlined,
  FullscreenExitOutlined,
  FullscreenOutlined,
  QuestionCircleOutlined,
  RedoOutlined,
  SaveOutlined,
  SearchOutlined,
  UndoOutlined,
} from "@ant-design/icons";
import {
  BasicTextStyleButton,
  BlockTypeSelect,
  ColorStyleButton,
  CreateLinkButton,
  NestBlockButton,
  TextAlignButton,
  UnnestBlockButton,
  useBlockNoteEditor,
  useComponentsContext,
} from "@blocknote/react";
import type { WritingPrefs } from "../../hooks/use-writing-prefs";
import { CommandHelpDialog } from "./command-help";
import { FindBar } from "./find-bar";
import type { FindReplaceHandle } from "./find-replace";
import { WritingSettings } from "./writing-settings";

interface EditorToolbarProps {
  prefs: WritingPrefs;
  setPref: <K extends keyof WritingPrefs>(key: K, value: WritingPrefs[K]) => void;
  status?: ReactNode;
  focus?: ToolbarFocus;
  save?: ToolbarSave;
  find?: ToolbarFind;
}

export interface ToolbarFind {
  handle: FindReplaceHandle;
  open: boolean;
  focusSeq: number;
  initialQuery: string;
  onReplacedAll?: () => void;
  replaceDisabled?: boolean;
  onOpen: () => void;
  onClose: () => void;
}

export interface ToolbarFocus {
  active: boolean;
  onToggle: () => void;
}

export interface ToolbarSave {
  onSave: () => void;
  saving: boolean;
}

export function EditorToolbar({ prefs, setPref, status, focus, save, find }: EditorToolbarProps) {
  const editor = useBlockNoteEditor();
  const components = useComponentsContext();
  const [helpOpen, setHelpOpen] = useState(false);
  if (components === undefined) return null;
  const { FormattingToolbar } = components;

  return (
    <FormattingToolbar.Root className="ai-writing-toolbar bn-toolbar">
      <BlockTypeSelect />
      <BasicTextStyleButton basicTextStyle="bold" />
      <BasicTextStyleButton basicTextStyle="italic" />
      <BasicTextStyleButton basicTextStyle="underline" />
      <BasicTextStyleButton basicTextStyle="strike" />
      <ColorStyleButton />
      <TextAlignButton textAlignment="left" />
      <TextAlignButton textAlignment="center" />
      <TextAlignButton textAlignment="right" />
      <NestBlockButton />
      <UnnestBlockButton />
      <CreateLinkButton />
      <div className="flex-1" />
      <FormattingToolbar.Button
        label="撤销"
        mainTooltip="撤销"
        icon={<UndoOutlined />}
        onClick={() => editor.undo()}
      />
      <FormattingToolbar.Button
        label="重做"
        mainTooltip="重做"
        icon={<RedoOutlined />}
        onClick={() => editor.redo()}
      />
      {find !== undefined && (
        <FormattingToolbar.Button
          label="查找"
          mainTooltip="查找"
          icon={<SearchOutlined />}
          onClick={find.onOpen}
        />
      )}
      {save !== undefined && (
        <FormattingToolbar.Button
          label="保存"
          mainTooltip="保存"
          icon={<SaveOutlined />}
          isDisabled={save.saving}
          onClick={save.onSave}
        />
      )}
      <WritingSettings prefs={prefs} setPref={setPref}>
        <FormattingToolbar.Button label="写作设置" mainTooltip="写作设置" icon={<FontSizeOutlined />} />
      </WritingSettings>
      <FormattingToolbar.Button
        label="命令帮助"
        mainTooltip="命令帮助"
        icon={<QuestionCircleOutlined />}
        onClick={() => setHelpOpen(true)}
      />
      <CommandHelpDialog open={helpOpen} onOpenChange={setHelpOpen} />
      {focus !== undefined && (
        <FormattingToolbar.Button
          label={focus.active ? "退出专注" : "专注模式"}
          mainTooltip={focus.active ? "退出专注" : "专注模式"}
          icon={focus.active ? <FullscreenExitOutlined /> : <FullscreenOutlined />}
          onClick={focus.onToggle}
        />
      )}
      {status !== undefined && <div className="ml-2">{status}</div>}
      {find !== undefined && find.open && (
        <FindBar
          handle={find.handle}
          focusSeq={find.focusSeq}
          initialQuery={find.initialQuery}
          onReplacedAll={find.onReplacedAll}
          replaceDisabled={find.replaceDisabled}
          onClose={find.onClose}
        />
      )}
    </FormattingToolbar.Root>
  );
}
