import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { TagChip, TypeChip } from "./tag-chip";

describe("TagChip（用户标签：tint 底）", () => {
  it("按文案 hash 取 tint 类 + 墨字 + 与 TypeChip 同形状类", () => {
    const html = renderToString(<TagChip>宗门</TagChip>);
    expect(html).toContain("bg-tag-yellow");
    expect(html).toContain("text-foreground");
    expect(html).toContain("rounded-sm");
    expect(html).toContain("text-xs");
  });

  it("富内容（非单字符串 children）显式给 label 时按 label 取色；不给则回落首色且不抛错", () => {
    expect(renderToString(<TagChip label="宗门">宗门 →</TagChip>)).toContain("bg-tag-yellow");
    expect(renderToString(<TagChip>{["宗门", "→"]}</TagChip>)).toContain("bg-tag-sky");
  });
});

describe("TypeChip（类型/分类徽标：中性底，不参与 tint）", () => {
  it("描边式：浅底 + 1px 彩色边框 + 随主题翻转的字色，且**不含**任何 tint 底色类", () => {
    const html = renderToString(<TypeChip>章</TypeChip>);
    expect(html).toContain("bg-accent");
    expect(html).toContain("border-type-badge-border");
    expect(html).toContain("text-foreground");
    expect(html).not.toContain("bg-tag-");
    expect(html).not.toContain("bg-type-badge");
    expect(html).not.toContain("border-type-badge-border-soft");
  });

  it('tone="soft"：只换边框类（软灰）——默认红褐类不得并存', () => {
    const html = renderToString(<TypeChip tone="soft">章</TypeChip>);
    expect(html).toContain("border-type-badge-border-soft");
    expect(html).not.toMatch(/border-type-badge-border(?!-)/);
    expect(html).toContain("bg-accent");
    expect(html).toContain("text-foreground");
    expect(html).not.toContain("bg-tag-");
  });

  it("形状类与 TagChip 一致（并排时基线/圆角/字号不漂移）", () => {
    const html = renderToString(<TypeChip>章</TypeChip>);
    for (const cls of ["inline-flex", "items-center", "rounded-sm", "px-1", "py-0.5", "text-xs", "whitespace-nowrap"]) {
      expect(html, cls).toContain(cls);
    }
  });

  it("附加类与 children 照传（截断/伸缩由调用点给）", () => {
    const html = renderToString(<TypeChip className="shrink-0 truncate">大纲节点</TypeChip>);
    expect(html).toContain("shrink-0");
    expect(html).toContain("truncate");
    expect(html).toContain("大纲节点");
  });
});
