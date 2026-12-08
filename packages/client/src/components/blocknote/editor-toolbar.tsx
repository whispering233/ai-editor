// 常显写作工具条（卡 13.1，骨架）：章正文与参考资料正文共用——随块编辑器组件内置，两页自动获得
// （DESIGN.md §Components 的「唯一实现」）。契约：docs/ui/DESIGN.md §Components「写作面（工具条 / 专注模式）」
// ——几何 40px（4px 内边距 + 32px 档按钮）、底 = 正文底（跟 §Colors「写作面偏好」的纸张走）、
// 底部 1px 结构描边、无阴影、sticky 贴**内层滚动容器顶**（页头之下——批 17 起章正文页与参考资料页都是页头常驻，见 DESIGN.md §Layout「页头常驻」）；样式唯一入口 = 同目录 blocknote.css。
//
// 渲染位：作为 `BlockNoteView` 的 children —— 落在 `.bn-container` 内、contentEditable **之外**，
// 但在 BlockNoteContext + ComponentsContext 之内 ⇒ 这里既能拿 editor，也能直接用库自带的按钮组件
// （与本仓无 jsdom：库按钮的行为由浏览器走查承担，同 document-editor.tsx 的口径）。
// - 左侧 = 库自带按钮组装：它们无选中时各自回落到光标所在块，故常显可用；激活态由库管理。
// - 右侧撤销/重做自绘：库没有 `canUndo`，只有 `undo()` / `redo()` 返回「是否真的改了内容」
//   ⇒ **不做禁用态**（宁可点了没反应，也不要假禁用，见 DESIGN.md 同段落）。
// - 本文件不写色值 / 不写 `--bn-*` 覆盖 / 不拼接类名（守卫 design-discipline.test.ts）。
// - 卡 13.2：右端「写作设置」（撤销 / 重做之后）——偏好数据由 `DocumentEditor` 经 props 传入
//   （**不在这里再调 useWritingPrefs**：两份状态会互不同步）。
// - 卡 13.4：右端再加两段可选内容——`status`（状态区：章正文页的字数 · 保存态，13.6 的保存时间戳
//   复用同一位置）与 `focus`（专注模式开关）。两者都是页面注入：不传 = 不渲染（参考资料页因此天然
//   没有专注入口，见 DESIGN.md §Components「专注模式入口」）。
// - 卡 13.5：右端「写作设置」与「专注模式」之间再插「命令帮助」按钮（打开同目录 command-help.tsx 的
//   静态弹窗；与工具条按钮集同卡维护）。**开合状态就本组件持有**（弹窗受控、不进 store）。
// - 卡 14.1：右端「重做」之后加可选「保存」按钮（`save` 由页面注入；**章正文页与参考资料详情页（编辑态）
//   各自注入**，草稿态与其它页面不传 = 不渲染）。动机见 DESIGN.md §Components
//   「为什么手动「保存」放在工具条而不是页头」：工具条随正文 sticky（与滚动位置无关），而页头不是。
//   `saving` 期间禁用（防连点双发）；**不在这里做「有无待存内容」判断**——点击恒发一次 PUT，
//   保证点击必有可见反应（成功后 toast「已保存」+ 状态转「保存中…」→「已保存 · HH:MM」；
//   自动保存只改文字、不弹 toast）。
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
      {/* 撑开左侧，把右端按钮推到工具条末尾（13.4/13.5 的命令帮助、专注模式接在这之后） */}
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
      {/* 手动保存（章正文页 / 参考资料详情页编辑态注入，卡 14.1）：与撤销/重做同一套库按钮构件 */}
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
      {/* 命令帮助（卡 13.5）：静态弹窗的入口——与撤销/重做同一套库按钮构件 */}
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
