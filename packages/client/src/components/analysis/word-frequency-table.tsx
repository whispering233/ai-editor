import { TypeChip } from "@/components/ui/tag-chip";
import { formatChars } from "@/lib/writing-stats";
import { coverageDetail, formatCoverage, type AnalysisWord } from "@/lib/analysis";

export interface WordFrequencyTableProps {
  words: readonly AnalysisWord[];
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
