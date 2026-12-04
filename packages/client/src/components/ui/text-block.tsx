// 只读长文本块（契约：DESIGN.md §Components `text-block`；任务卡见 `docs/design/tasks.md` T01）
//
// 为什么要有它：调试页原先用只读 `TextArea`（提示词）与裸 `<pre>`（上下文全文）展示长文本，
// 两者都有同一个毛病——**表单控件的值不属于文档文本**，浏览器 Ctrl+F 搜不到，且没有行号可指认。
// 本组件只做三件事：行号槽 / 换行开关 / 复制；**不认识** markdown、JSON、折叠、语法高亮
// （折叠由调用点控制传入文本的行数，搜索交给浏览器查找，理由与否决记录见 DESIGN.md §Rejected）。
//
// 三条实现约束（改之前先读）：
// 1. **等宽字体类挂外层 `div`**：antd 根元素会注入无层的 `font-*`，挂在它上面会被压掉；
//    这里的外层是普通 `div`，但保持同一条写法以免以后换壳时踩坑。
// 2. **行号按逻辑行编号**：一行 = 一个 `\n` 分隔的段落；软折出来的续行不重复编号（与编辑器一致）。
//    行号 `aria-hidden` + `select-none`，既不进读屏也不进选区（复制按钮另给原文）。
// 3. **空行也要占一行高**：逐行渲染时空串会塌成 0 高，行号与行内容就错位了 ⇒ 行 `min-h-5` 撑住。
import { useState } from "react";
import { Button, Switch } from "antd";
import { CopyOutlined } from "@ant-design/icons";
import { cn } from "@/lib/utils";

/** 壳串（描边 + 淡底 + 6px 圆角 = `{rounded.sm}`；与它替换掉的裸 `<pre>` 同档，迁移零像素漂移） */
const SHELL_CLASS = "rounded-md border border-border bg-muted/40";

/** 滚动区限高：与旧 `TextArea` 的 `maxRows=20` 同一量级（约 20 行），不做成可配项 */
const BODY_CLASS = "max-h-96 overflow-auto p-2 font-mono text-xs leading-5";

/** 一行 = 一个逻辑行；`min-h-5` 保证空行不塌（见文件头第 3 条） */
const LINE_CLASS = "flex min-h-5";

/** 行号槽：右对齐 + 等宽数字；`select-none` 让它不进选区 */
const LINE_NUMBER_CLASS = "min-w-6 shrink-0 select-none pr-2 text-right tabular-nums text-muted-foreground/70";

export interface TextBlockProps {
  /** 要显示的原文（行号与复制都不改变它） */
  text: string;
  /** 无障碍名（读屏与测试定位用） */
  label: string;
  /**
   * 复制回调（`toast` 由调用点发）。**不传就不渲染复制按钮**：
   * 调用点若在块外另有复制入口（如提示词卡的视图切换行），避免出现两个复制按钮。
   */
  onCopy?: (text: string) => void;
  /** 缺省软折（`whitespace-pre-wrap`）；关 = 逐行不折、横向滚（看对齐 / 逐行保真时用） */
  defaultWrap?: boolean;
  /** 附加类（外边距 / 网格位置由调用点给） */
  className?: string;
}

/** 只读长文本块（SSR 走查入口；纯展示，交互只有换行开关与复制） */
export function TextBlock({ text, label, onCopy, defaultWrap = true, className }: TextBlockProps) {
  const [wrap, setWrap] = useState(defaultWrap);
  const lines = text.split("\n");

  return (
    <div className={cn(SHELL_CLASS, className)}>
      <div className="flex items-center gap-2 border-b border-border/60 px-2 py-1">
        <span className="text-xs text-muted-foreground">换行</span>
        <Switch size="small" checked={wrap} onChange={setWrap} aria-label="换行" />
        {onCopy !== undefined && (
          <Button
            size="small"
            type="text"
            icon={<CopyOutlined />}
            className="ml-auto"
            onClick={() => onCopy(text)}
          >
            复制
          </Button>
        )}
      </div>
      <div
        role="region"
        aria-label={label}
        className={cn(BODY_CLASS, wrap ? "whitespace-pre-wrap" : "whitespace-pre")}
      >
        {lines.map((line, index) => (
          <div key={index} className={LINE_CLASS}>
            <span aria-hidden className={LINE_NUMBER_CLASS}>
              {index + 1}
            </span>
            {/* `break-words`：`pre-wrap` 只在空格/换行处折，遇到长英文串（JSON 的键名、URL）仍会横向滚出——
                换行开关的语义是「不出现横向滚动」，所以补一条按词内断行的兜底 */}
            <span className="min-w-0 flex-1 break-words">{line}</span>
          </div>
        ))}
      </div>
    </div>
  );
}