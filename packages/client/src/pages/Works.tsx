import { resolveAuthor, type AuthorEntry } from "@whispering233/ai-editor-shared";
import Markdown from "@ant-design/x-markdown";
import { AUTHOR_MISSING_HINT } from "../lib/workspace";
import { PageHeader } from "@/components/ui/page-header";
import { SectionCard } from "@/components/ui/section-card";
import { EmptyState } from "@/components/ui/empty-state";
import { useProjectStore } from "../stores/project";

export function WorksBody({ author }: { author: AuthorEntry | null }) {
  if (author === null) return <EmptyState padding="sm">{AUTHOR_MISSING_HINT}</EmptyState>;
  return (
    <div className="flex flex-col gap-4">
      {author.works.map((work) => (
        <SectionCard key={work.id} title={work.name}>
          <Markdown>{work.intro}</Markdown>
        </SectionCard>
      ))}
    </div>
  );
}

export default function Works() {
  const authorId = useProjectStore((s) => s.config?.authorId ?? null);
  return (
    <section className="flex h-full min-h-0 flex-col">
      <PageHeader title="作品介绍" />
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <WorksBody author={resolveAuthor(authorId)} />
      </div>
    </section>
  );
}
