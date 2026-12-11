// 作家介绍页（`#/author`）——预置作家介绍的只读 markdown（契约 = `docs/ui/DESIGN.md` §作家文风练习区「作家介绍」）。
// 数据 = shared `AUTHOR_CATALOG`（产品预置文本，**没有端点**，客户端与 AI 工具读同一份）；作家未解析 → 空态。
// 分层：`AuthorIntroBody` = 纯展示（导出供 SSR 走查，仓内无 jsdom）；默认导出 = 容器（取当前工作区的作家 id）。
import { resolveAuthor, type AuthorEntry } from "@whispering233/ai-editor-shared";
import Markdown from "@ant-design/x-markdown";
import { AUTHOR_MISSING_HINT } from "../lib/workspace";
import { PageHeader } from "@/components/ui/page-header";
import { SectionCard } from "@/components/ui/section-card";
import { EmptyState } from "@/components/ui/empty-state";
import { useProjectStore } from "../stores/project";

/** 卡片面（作家名 + 介绍 markdown）；作家未解析 = 空态 */
export function AuthorIntroBody({ author }: { author: AuthorEntry | null }) {
  if (author === null) return <EmptyState padding="sm">{AUTHOR_MISSING_HINT}</EmptyState>;
  return (
    <SectionCard title={author.name}>
      <Markdown>{author.intro}</Markdown>
    </SectionCard>
  );
}

export default function AuthorIntro() {
  const authorId = useProjectStore((s) => s.config?.authorId ?? null);
  return (
    <section className="flex h-full min-h-0 flex-col">
      <PageHeader title="作家介绍" />
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <AuthorIntroBody author={resolveAuthor(authorId)} />
      </div>
    </section>
  );
}
