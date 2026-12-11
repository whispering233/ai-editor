// 常显写作工具条（章正文与参考资料正文共用，随块编辑器组件内置）：契约见 docs/ui/DESIGN.md §Components「写作面（工具条 / 专注模式）」；渲染位 = `BlockNoteView` 的 children（库 context 之内、contentEditable 之外）。
// 样式唯一入口 = 同目录 blocknote.css（不写色值 / 不写 `--bn-*` 覆盖 / 不拼接类名）；右键撤销 / 重做自绘且**不做禁用态**（库没有 canUndo）；status / focus / save 由页面注入，不传 = 不渲染；**不得**在工具条内再调 `useWritingPrefs`（偏好由页面经 props 下发，两份状态会互不同步）。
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
  /** 写作面偏好（全局一份，状态归 DocumentEditor 持有） */
  prefs: WritingPrefs;
  /** 单字段更新（写作设置下拉用） */
  setPref: <K extends keyof WritingPrefs>(key: K, value: WritingPrefs[K]) => void;
  /** 右侧最右端的状态区（章正文页：字数 · 保存态；专注模式下它是页头那行的唯一去处）——
   * 不传 = 不渲染（参考资料页的字数/保存态不在工具条） */
  status?: ReactNode;
  /** 专注模式开关（仅章正文页注入；不传 = 工具条不渲染专注按钮） */
  focus?: ToolbarFocus;
  /** 手动保存（章正文页 / 参考资料详情页编辑态各自注入；不传 = 工具条不渲染保存按钮） */
  save?: ToolbarSave;
  /** 查找条（可编辑态注入；只读预览不传 = 无查找入口） */
  find?: ToolbarFind;
}

/** 查找条（开合状态在 `DocumentEditor`：`Mod+F` 由它监听，条只负责显示与输入） */
export interface ToolbarFind {
  handle: FindReplaceHandle;
  /** 条是否展开（第二行） */
  open: boolean;
  /** 每次 +1 = 请求聚焦输入框（首次打开 / 再按 `Mod+F`） */
  focusSeq: number;
  /** 打开时带入的选区文本（空串 = 不带入） */
  initialQuery: string;
  /** 触发过「全部替换」（章节页给下一次保存带 `force_snapshot`；参考资料页不传） */
  onReplacedAll?: () => void;
  /** 「全部替换」额外禁用（章节页传 `saving`） */
  replaceDisabled?: boolean;
  onOpen: () => void;
  onClose: () => void;
}

/** 专注模式开关（页面注入给工具条的那一份状态） */
export interface ToolbarFocus {
 /** 当前是否处于专注模式（决定按钮文案与图标） */
  active: boolean;
 /** 进入 / 退出（同一按钮切换） */
  onToggle: () => void;
}

/** 手动保存开关（页面注入：点击 = 立即落盘一次，`saving` = 在途标志，用于禁用防连点） */
export interface ToolbarSave {
 /** 点击处理：页面恒发一次保存请求（无待存内容也重发） */
  onSave: () => void;
 /** 保存请求在途（true 时按钮禁用） */
  saving: boolean;
}

export function EditorToolbar({ prefs, setPref, status, focus, save, find }: EditorToolbarProps) {
  const editor = useBlockNoteEditor();
  const components = useComponentsContext();
  // 命令帮助弹窗的开合（本组件私有：弹窗受控，状态不往上传）
  const [helpOpen, setHelpOpen] = useState(false);
  // BlockNoteView 内必有 ComponentsContext（本组件只作为它的 children 用）；此守卫只为类型收敛
  if (components === undefined) return null;
  const { FormattingToolbar } = components;

  return (
    // 容器 = 库自带工具条表皮（ariakit：按钮的 ToolbarItem 上下文 + `bn-toolbar` 收窄按钮宽度/画激活态）；
    // `ai-writing-toolbar` 是本仓的覆写点（纸色底 / 无阴影 / `overflow:visible` + 窄幅折行 → blocknote.css）。
    <FormattingToolbar.Root className="ai-writing-toolbar bn-toolbar">
      {/* 块类型下拉 + 粗/斜/下/删（**不要 code**：本仓正文不展示代码样式）/ 颜色 / 对齐 / 缩进 / 链接 */}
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
      {/* 撑开左侧，把右端按钮推到工具条末尾（命令帮助、专注模式接在这之后） */}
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
      {/* 查找（可编辑态才注入）：展开工具条下方的第二行；完整交互见 find-bar.tsx */}
      {find !== undefined && (
        <FormattingToolbar.Button
          label="查找"
          mainTooltip="查找"
          icon={<SearchOutlined />}
          onClick={find.onOpen}
        />
      )}
      {/* 手动保存（章正文页 / 参考资料详情页编辑态注入）：与撤销/重做同一套库按钮构件 */}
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
      {/* 命令帮助：静态弹窗的入口——与撤销/重做同一套库按钮构件 */}
      <FormattingToolbar.Button
        label="命令帮助"
        mainTooltip="命令帮助"
        icon={<QuestionCircleOutlined />}
        onClick={() => setHelpOpen(true)}
      />
      <CommandHelpDialog open={helpOpen} onOpenChange={setHelpOpen} />
      {/* 专注模式（仅章正文页注入）：同一按钮切换进/出，走与撤销/重做同一套库按钮构件
          （DESIGN.md §Components：入口收在工具条右端，不另起悬浮条） */}
      {focus !== undefined && (
        <FormattingToolbar.Button
          label={focus.active ? "退出专注" : "专注模式"}
          mainTooltip={focus.active ? "退出专注" : "专注模式"}
          icon={focus.active ? <FullscreenExitOutlined /> : <FullscreenOutlined />}
          onClick={focus.onToggle}
        />
      )}
      {/* 状态区（右端最右）：字数 · 保存态——与页头说明行同一份文案，两处不同时显示 */}
      {status !== undefined && <div className="ml-2">{status}</div>}
      {/* 查找条：`basis-full` 把它折到工具条第二行（同一 sticky 容器内，不另起悬浮条） */}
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
