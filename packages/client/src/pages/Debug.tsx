// 调试页（一级页 `#/debug`；契约 = docs/ui/DESIGN.md `debug-page`）
//
// 两张卡：「提示词」（**本书**的覆盖，随书走；无项目 = 空态）与「会话上下文」（读当前项目的会话文件）。
// 契约见 docs/ui/DESIGN.md `debug-page`；观察面口径见 docs/design/20-context.md §2.2。
// 页面结构对齐设置页：`PageHeader` + 纵向 `SectionCard` 列表（全站统一内边距与页头分割线）。
import { PageHeader } from "@/components/ui/page-header";
import { ContextInspector } from "@/components/debug/context-inspector";
import { PromptOverrideCard } from "@/components/debug/prompt-override-card";

export default function Debug() {
  return (
    <section>
      <PageHeader title="调试模式" className="mb-3" />
      <div className="flex flex-col gap-3">
        <PromptOverrideCard />
        <ContextInspector />
      </div>
    </section>
  );
}
