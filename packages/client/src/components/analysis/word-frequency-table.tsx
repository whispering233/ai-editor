// 词频表（DESIGN.md `text-analysis-page`「词频」）：真 `<table>`（先例 = EntityList 的 thead 语言），
// 不用 antd `Table`。
//
// 列 = # / 词（专有词行尾挂 `TypeChip`）/ 次数 / 覆盖率。排序由服务端给定（次数降序），
// 客户端只做搜索与类型筛选——两处各排一次必然漂移。

import { TypeChip } from "@/components/ui/tag-chip";
import { formatChars } from "@/lib/writing-stats";
import { coverageDetail, formatCoverage, type AnalysisWord } from "@/lib/analysis";

export interface WordFrequencyTableProps {
  words: readonly AnalysisWord[];
  /** 参与统计的章数（覆盖率分母；0 时单元格回 `—`） */
  totalChapters: number;
}

export function WordFrequencyTable({ words, totalChapters }: WordFrequencyTableProps) {
  return (
    <div className="overflow-hidden rounded-md border border-border">
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="border-b border-border bg-muted/50 text-xs text-muted-foreground/70">
            <th className="w-12 px-3 py-2 font-normal">#</th>
            <th className="px-3 py-2 font-normal">词</th>
            <th className="w-20 px-3 py-2 text-right font-normal">次数</th>
            <th className="w-24 px-3 py-2 text-right font-normal">覆盖率</th>
          </tr>
        </thead>
        <tbody>
          {words.map((word, index) => (
            <tr key={word.word} className="border-b border-border last:border-0 hover:bg-muted/50">
              <td className="px-3 py-2 tabular-nums text-muted-foreground">{index + 1}</td>
              <td className="px-3 py-2">
                <span className="mr-2 break-all">{word.word}</span>
                {word.kind === "entity" && <TypeChip>专有词</TypeChip>}
              </td>
              <td className="px-3 py-2 text-right tabular-nums">{formatChars(word.count)}</td>
              <td
                className="px-3 py-2 text-right tabular-nums"
                title={coverageDetail(word.chapters, totalChapters)}
              >
                {formatCoverage(word.chapters, totalChapters)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
