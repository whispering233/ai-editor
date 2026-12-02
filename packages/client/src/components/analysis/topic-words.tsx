// 主题词榜（DESIGN.md `text-analysis-page`「关键词」）：一组一张 `card`，行 = 词 + 覆盖率 + 次数。
//
// 排序口径在服务端（覆盖率降序 + 门槛 + 实体豁免），本组件只渲染；不显示分值——口径无法被
// 用户验证的分值等于黑箱，两个原始量（覆盖章数 / 全书次数）本身就能被验证。

import type { TextAnalysisKeyword } from "@whispering233/ai-editor-shared";
import { SectionCard } from "@/components/ui/section-card";
import { formatChars } from "@/lib/writing-stats";
import { coverageDetail, formatCoverage } from "@/lib/analysis";

export interface TopicWordsProps {
  title: string;
  words: readonly TextAnalysisKeyword[];
  /** 参与统计的章数（覆盖率分母） */
  totalChapters: number;
  /** 该组为空时的说明（例如普通词被门槛全部挡住） */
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
