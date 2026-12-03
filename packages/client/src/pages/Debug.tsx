// 调试页（一级页 `#/debug`；契约 = docs/ui/DESIGN.md `debug-page`）
//
// 本批只有「提示词」卡；「上下文组成」卡属第二批（docs/design/backlog.md「上下文组成观察面」）。
// 页面结构对齐设置页：`PageHeader` + 纵向 `SectionCard` 列表（全站统一内边距与页头分割线）。
import { PageHeader } from "@/components/ui/page-header";
import { PromptOverrideCard } from "@/components/debug/prompt-override-card";

export default function Debug() {
  return (
    <section>
      <PageHeader title="调试模式" className="mb-3" />
      <div className="flex flex-col gap-3">
        <PromptOverrideCard />
      </div>
    </section>
  );
}
