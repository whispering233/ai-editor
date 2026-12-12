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
