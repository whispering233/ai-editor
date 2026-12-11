// 「命令帮助」弹窗：工具条右端入口的静态文档（用途 =「不让用户猜命令」的兜底），契约见 docs/ui/DESIGN.md `command-help`——条目只列**真实存在**的入口，与工具条按钮集同卡维护。
// 文案单源 = 库 zh 字典**经插值**（禁止手抄）；字典里没有的只有撤销 / 重做的 keymap（@blocknote/core 的 KeyboardShortcutsExtension）与本仓自绘六个按钮名，后者与 editor-toolbar 的 label 手工同值。
import { formatKeyboardShortcut } from "@blocknote/core";
import { zh } from "@blocknote/core/locales";
import { blockTypeSelectItems } from "@blocknote/react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../ui/dialog";
import { AUTOSAVE_DELAY_MS } from "../../lib/manuscript";

/** 一条帮助条目 */
interface CommandHelpEntry {
  /** 入口 / 命令名（库按钮与库菜单项一律取库字典文案；本仓自绘按钮见文件头 ② 的例外清单；
   * 唯「命令帮助」自身不收条目——自指条目无信息量，属有意例外，见 DESIGN.md §Components `command-help`）外） */
  name: string;
  /** 平台化后的快捷键文案（无快捷键的入口不写） */
  shortcut?: string;
  /** 一句话补充说明（斜杠菜单 / 添加块按钮 / 块手柄这类不是按钮的入口用） */
  note?: string;
}

/** 一个帮助分组（本工具条 / 编辑器内 / 快捷键） */
interface CommandHelpSection {
  title: string;
  entries: CommandHelpEntry[];
}

/** 字典里的快捷键原文 → 平台化文案（第二参数与库自身的调用一致：`generic.ctrl_shortcut`） */
function shortcut(raw: string): string {
  return formatKeyboardShortcut(raw, zh.generic.ctrl_shortcut);
}

/** 帮助内容 = 唯一数据源（弹窗与 `command-help.test.ts` 都消费它）。
 * 工具条的块类型下拉取自库的 `blockTypeSelectItems(zh)`：字面跟随库那份清单，不在本仓另抄一遍。 */
export function commandHelpSections(): CommandHelpSection[] {
  const toolbar = zh.formatting_toolbar;
  const dict = zh.slash_menu;
  return [
    {
      title: "写作工具条",
      entries: [
        {
          name: "块类型下拉",
          note: blockTypeSelectItems(zh)
            .map((item) => item.name)
            .join(" / "),
        },
        { name: toolbar.bold.tooltip },
        { name: toolbar.italic.tooltip },
        { name: toolbar.underline.tooltip },
        { name: toolbar.strike.tooltip },
        { name: toolbar.colors.tooltip },
        {
          name: "对齐",
          note: `${toolbar.align_left.tooltip} / ${toolbar.align_center.tooltip} / ${toolbar.align_right.tooltip}`,
        },
        { name: `${toolbar.nest.tooltip} / ${toolbar.unnest.tooltip}` },
        { name: toolbar.link.tooltip },
        { name: "撤销 / 重做" },
        {
          name: "保存",
          note: `立即把当前正文落盘；平时停止输入约 ${AUTOSAVE_DELAY_MS / 1000}s 会自动保存`,
        },
        {
          name: "写作设置",
          note: "字体 · 字号 · 行高 · 纸张 · 纹理 · 段首缩进",
        },
        {
          name: "专注模式",
          note: "仅章正文页；再点一次或按 Esc 退出",
        },
      ],
    },
    {
      title: "编辑器内",
      entries: [
        {
          name: "斜杠菜单",
          note: `${zh.placeholders.default}：${[
            dict.heading.title,
            dict.quote.title,
            dict.bullet_list.title,
            dict.code_block.title,
            dict.table.title,
            dict.image.title,
            dict.divider.title,
          ].join(" · ")} 等`,
        },
        {
          name: zh.side_menu.add_block_label,
          note: "块左侧的 ＋：在光标处打开斜杠菜单插入新块",
        },
        {
          name: "块手柄",
          note: `块左侧的手柄：按住拖拽排序；点击打开菜单（${zh.drag_handle.delete_menuitem} · ${zh.drag_handle.colors_menuitem}）`,
        },
      ],
    },
    {
      title: "快捷键",
      entries: [
        { name: toolbar.bold.tooltip, shortcut: shortcut(toolbar.bold.secondary_tooltip) },
        { name: toolbar.italic.tooltip, shortcut: shortcut(toolbar.italic.secondary_tooltip) },
        {
          name: toolbar.underline.tooltip,
          shortcut: shortcut(toolbar.underline.secondary_tooltip),
        },
        { name: toolbar.strike.tooltip, shortcut: shortcut(toolbar.strike.secondary_tooltip) },
        { name: toolbar.link.tooltip, shortcut: shortcut(toolbar.link.secondary_tooltip) },
        { name: toolbar.nest.tooltip, shortcut: shortcut(toolbar.nest.secondary_tooltip) },
        { name: toolbar.unnest.tooltip, shortcut: shortcut(toolbar.unnest.secondary_tooltip) },
        // 字典没有撤销 / 重做（见文件头 ② 的出处）：keymap 原文 = `Mod-z` / `Mod-y`
        { name: "撤销", shortcut: shortcut("Mod+Z") },
        { name: "重做", shortcut: shortcut("Mod+Y") },
      ],
    },
  ];
}

export interface CommandHelpDialogProps {
  /** 是否打开（受控：状态归工具条） */
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** 「命令帮助」弹窗（受控叶子；工具条的「命令帮助」按钮打开它） */
export function CommandHelpDialog({ open, onOpenChange }: CommandHelpDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent width="xl">
        <DialogHeader>
          <DialogTitle>命令帮助</DialogTitle>
          <DialogDescription>
            写作工具条上的入口，以及编辑器内建的命令；快捷键按当前系统显示（Mac = ⌘，Windows / Linux =
            Ctrl）。
          </DialogDescription>
        </DialogHeader>
        {commandHelpSections().map((section) => (
          <section key={section.title} className="flex flex-col gap-2">
            <h3 className="text-sm font-medium text-foreground">{section.title}</h3>
            <ul className="flex flex-col gap-1.5">
              {section.entries.map((entry) => (
                <li key={entry.name} className="flex items-start justify-between gap-4">
                  <span className="flex flex-col">
                    {/* 名称沿用弹窗正文的 text-sm（DialogContent 已定档），只有补充说明降一档 */}
                    <span>{entry.name}</span>
                    {entry.note !== undefined && (
                      <span className="text-xs text-muted-foreground">{entry.note}</span>
                    )}
                  </span>
                  {entry.shortcut !== undefined && (
                    <kbd className="shrink-0 text-xs text-muted-foreground">{entry.shortcut}</kbd>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </DialogContent>
    </Dialog>
  );
}
