import { Popover, Segmented } from "antd";
import type { ReactNode } from "react";
import {
  WRITING_FONT_OPTIONS,
  WRITING_FONT_SIZE_OPTIONS,
  WRITING_INDENT_OPTIONS,
  WRITING_LINE_HEIGHT_OPTIONS,
  WRITING_PAPER_OPTIONS,
  WRITING_PAPER_TEXTURE_OPTIONS,
  type WritingFont,
  type WritingFontSize,
  type WritingLineHeight,
  type WritingPaper,
  type WritingPaperTexture,
  type WritingPrefs,
} from "../../hooks/use-writing-prefs";

interface WritingSettingsProps {
  prefs: WritingPrefs;
  setPref: <K extends keyof WritingPrefs>(key: K, value: WritingPrefs[K]) => void;
  children: ReactNode;
}

function PrefRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-2">
      <span className="w-14 shrink-0 text-xs text-muted-foreground">{label}</span>
      {children}
    </div>
  );
}

export function WritingSettings({ prefs, setPref, children }: WritingSettingsProps) {
  return (
    <Popover
      trigger="click"
      placement="bottomRight"
      content={
        <div className="flex flex-col gap-2">
          <PrefRow label="字体">
            <Segmented<WritingFont>
              size="small"
              value={prefs.font}
              options={WRITING_FONT_OPTIONS}
              onChange={(value) => setPref("font", value)}
            />
          </PrefRow>
          <PrefRow label="字号">
            <Segmented<WritingFontSize>
              size="small"
              value={prefs.fontSize}
              options={WRITING_FONT_SIZE_OPTIONS}
              onChange={(value) => setPref("fontSize", value)}
            />
          </PrefRow>
          <PrefRow label="行高">
            <Segmented<WritingLineHeight>
              size="small"
              value={prefs.lineHeight}
              options={WRITING_LINE_HEIGHT_OPTIONS}
              onChange={(value) => setPref("lineHeight", value)}
            />
          </PrefRow>
          <PrefRow label="纸张">
            <Segmented<WritingPaper>
              size="small"
              value={prefs.paper}
              options={WRITING_PAPER_OPTIONS}
              onChange={(value) => setPref("paper", value)}
            />
          </PrefRow>
          <PrefRow label="纹理">
            <Segmented<WritingPaperTexture>
              size="small"
              value={prefs.paperTexture}
              options={WRITING_PAPER_TEXTURE_OPTIONS}
              onChange={(value) => setPref("paperTexture", value)}
            />
          </PrefRow>
          <PrefRow label="段首缩进">
            <Segmented<boolean>
              size="small"
              value={prefs.indent}
              options={WRITING_INDENT_OPTIONS}
              onChange={(value) => setPref("indent", value)}
            />
          </PrefRow>
        </div>
      }
    >
      {children}
    </Popover>
  );
}
