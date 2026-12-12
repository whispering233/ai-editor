import { Button, InputNumber, Segmented, Select, Switch } from "antd";
import type { ReactNode } from "react";
import { ANALYSIS_LIMITS } from "@whispering233/ai-editor-shared";
import { SectionCard } from "@/components/ui/section-card";
import type { AnalysisBookConfig, AnalysisDisplayConfig } from "@/lib/analysis-config";

export interface AnalysisConfigPanelProps {
  display: AnalysisDisplayConfig;
  book: AnalysisBookConfig;
  onDisplayChange: (patch: Partial<AnalysisDisplayConfig>) => void;
  onBookChange: (patch: Partial<AnalysisBookConfig>) => void;
  onResetDisplay: () => void;
  onResetBook: () => void;
  onResetAll: () => void;
  recomputing: boolean;
}

interface ConfigRowProps {
  label: string;
  hint?: string;
  control: ReactNode;
}

function ConfigRow({ label, hint, control }: ConfigRowProps) {
  return (
    <div className="py-2">
      <div className="text-sm">{label}</div>
      {hint !== undefined && <div className="mt-0.5 text-xs text-muted-foreground">{hint}</div>}
      <div className="mt-1">{control}</div>
    </div>
  );
}

function ConfigSection(props: {
  title: string;
  description: string;
  onReset: () => void;
  children: ReactNode;
}) {
  return (
    <SectionCard
      title={props.title}
      action={
        <Button size="small" onClick={props.onReset}>
          恢复默认
        </Button>
      }
    >
      <p className="mb-2 text-xs text-muted-foreground">{props.description}</p>
      <div className="divide-y divide-border">{props.children}</div>
    </SectionCard>
  );
}

export function AnalysisConfigPanel(props: AnalysisConfigPanelProps) {
  const { display, book, onDisplayChange, onBookChange } = props;
  const wordListHint = `每条最多 ${ANALYSIS_LIMITS.wordList.maxChars} 字、最多 ${ANALYSIS_LIMITS.wordList.maxItems} 条`;

  return (
    <div className="flex flex-col gap-3">
      <ConfigSection
        title="词云"
        description="所有书共用一份（换书不会改字号与候选数）"
        onReset={props.onResetDisplay}
      >
        <ConfigRow
          label="候选词数"
          hint="取词频表前 N 个词铺开"
          control={
            <InputNumber
              style={{ width: "100%" }}
              min={ANALYSIS_LIMITS.words.min}
              max={ANALYSIS_LIMITS.words.max}
              value={display.words}
              onChange={(value) => {
                if (value !== null) onDisplayChange({ words: value });
              }}
            />
          }
        />
        <ConfigRow
          label="字号下限"
          hint="想更密就压小"
          control={
            <InputNumber
              style={{ width: "100%" }}
              min={ANALYSIS_LIMITS.minFont.min}
              max={ANALYSIS_LIMITS.minFont.max}
              value={display.minFont}
              onChange={(value) => {
                if (value !== null) onDisplayChange({ minFont: value });
              }}
            />
          }
        />
        <ConfigRow
          label="字号上限"
          hint="出现最多的那个词的字号"
          control={
            <InputNumber
              style={{ width: "100%" }}
              min={ANALYSIS_LIMITS.maxFont.min}
              max={ANALYSIS_LIMITS.maxFont.max}
              value={display.maxFont}
              onChange={(value) => {
                if (value !== null) onDisplayChange({ maxFont: value });
              }}
            />
          }
        />
        <ConfigRow
          label="画布高度上限"
          hint="候选词较多时加高，放不下的词才更少"
          control={
            <Segmented
              value={display.maxBox}
              onChange={(value) => onDisplayChange({ maxBox: Number(value) })}
              options={ANALYSIS_LIMITS.maxBox.options.map((option) => ({
                value: option,
                label: `${option}px`,
              }))}
            />
          }
        />
      </ConfigSection>

      <ConfigSection
        title="统计口径"
        description="按书保存（换书后各自独立）"
        onReset={props.onResetBook}
      >
        <ConfigRow
          label="最小覆盖章数"
          hint="关键词至少要出现在多少章里"
          control={
            <InputNumber
              style={{ width: "100%" }}
              min={ANALYSIS_LIMITS.minDocFreq.min}
              max={ANALYSIS_LIMITS.minDocFreq.max}
              value={book.minDocFreq}
              onChange={(value) => {
                if (value !== null) onBookChange({ minDocFreq: value });
              }}
            />
          }
        />
        <ConfigRow
          label="最小覆盖率（%）"
          hint="全书章数的百分比，与上一项取较大者"
          control={
            <InputNumber
              style={{ width: "100%" }}
              min={Math.round(ANALYSIS_LIMITS.minDocRatio.min * 100)}
              max={Math.round(ANALYSIS_LIMITS.minDocRatio.max * 100)}
              value={Math.round(book.minDocRatio * 100)}
              onChange={(value) => {
                if (value !== null) onBookChange({ minDocRatio: value / 100 });
              }}
            />
          }
        />
        <ConfigRow
          label="最小出现次数"
          hint="关键词在全书的累计次数下限"
          control={
            <InputNumber
              style={{ width: "100%" }}
              min={ANALYSIS_LIMITS.minCount.min}
              max={ANALYSIS_LIMITS.minCount.max}
              value={book.minCount}
              onChange={(value) => {
                if (value !== null) onBookChange({ minCount: value });
              }}
            />
          }
        />
        <ConfigRow
          label="专有词豁免"
          hint="人物 / 设定 / 地点的名字不按上面的门槛筛"
          control={
            <Switch
              checked={book.entityExempt}
              onChange={(checked) => onBookChange({ entityExempt: checked })}
            />
          }
        />
        <ConfigRow
          label="停用词"
          hint={`这些词不进统计（${wordListHint}）`}
          control={
            <Select
              mode="tags"
              className="w-full"
              value={book.stopwords}
              placeholder="输入后回车"
              tokenSeparators={[",", "，", " ", "\n"]}
              onChange={(value: string[]) => onBookChange({ stopwords: value })}
            />
          }
        />
        <ConfigRow
          label="保留词"
          hint="被误丢的词加回来（与停用词同词时以保留为准）"
          control={
            <Select
              mode="tags"
              className="w-full"
              value={book.keepWords}
              placeholder="输入后回车"
              tokenSeparators={[",", "，", " ", "\n"]}
              onChange={(value: string[]) => onBookChange({ keepWords: value })}
            />
          }
        />
      </ConfigSection>

      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          {props.recomputing ? "正在重算…" : "改完立即生效，不需要保存"}
        </p>
        <Button size="small" onClick={props.onResetAll}>
          全部恢复默认
        </Button>
      </div>
    </div>
  );
}
