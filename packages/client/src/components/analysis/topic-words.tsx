import type { TextAnalysisKeyword } from "@whispering233/ai-editor-shared";
import { SectionCard } from "@/components/ui/section-card";
import { formatChars } from "@/lib/writing-stats";
import { coverageDetail, formatCoverage } from "@/lib/analysis";

export interface TopicWordsProps {
  title: string;
  words: readonly TextAnalysisKeyword[];
  totalChapters: number;
  emptyText: string;
}

export function TopicWords({ title, words, totalChapters, emptyText }: TopicWordsProps) {
  return (
    <SectionCard title={title}>
      <p className="mb-2 text-xs text-muted-foreground">按覆盖章节比例排序</p>
      {words.length === 0 ? (
        <p className="py-1 text-sm text-muted-foreground">{emptyText}</p>
      ) : (
        <ul className="divide-y divide-hairline-soft">
          {words.map((word) => (
            <li key={word.word} className="flex items-center gap-3 py-2 text-sm">
              <span className="min-w-0 flex-1 truncate">{word.word}</span>
              <span
                className="shrink-0 tabular-nums text-muted-foreground"
                title={coverageDetail(word.chapters, totalChapters)}
              >
                覆盖 {formatCoverage(word.chapters, totalChapters)}
              </span>
              <span className="w-20 shrink-0 text-right tabular-nums text-muted-foreground">
                {formatChars(word.count)} 次
              </span>
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  );
}
