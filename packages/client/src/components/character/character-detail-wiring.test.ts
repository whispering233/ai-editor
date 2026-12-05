// 人物「正文提及」接线的源码守卫（仓内无 jsdom；真实点击由浏览器核对承担）
// 守住三处一改就静默失效的约定：点行先过离开守卫、页头与 tab 共用同一份数据、tab 追加在末尾。
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = readFileSync(
  new URL("./character-detail.tsx", import.meta.url),
  "utf8",
);

/** 组件内某个函数声明到其闭合行（同缩进的 `  }`）之间的源码 */
function functionSource(start: string): string {
  const from = source.indexOf(start);
  expect(from).toBeGreaterThan(-1);
  const end = source.indexOf("\n  }\n", from);
  expect(end).toBeGreaterThan(-1);
  return source.slice(from, end);
}

describe("人物正文提及接线", () => {
  it("点提及行先 confirmLeave() 再 navigate，不允许绕过未保存守卫", () => {
    const open = functionSource("async function handleOpenChapter");
    expect(open).toContain("await confirmLeave()");
    expect(open.indexOf("confirmLeave()")).toBeLessThan(open.indexOf("navigate("));
    expect(source).toContain("onOpenChapter: (chapterId) => void handleOpenChapter(chapterId)");
  });

  it("页头摘要与第五 tab 共用同一份 mentions 状态（不在 tab 内另发请求）", () => {
    expect(source).toContain("const mentionSummary = mentions?.data ?? null;");
    expect(source).toContain("<CharacterMentions {...mentions} />");
    expect(source).not.toContain("listCharacterMentions(id, { offset: 0");
  });

  it("正文提及 tab 追加在「其他关联」之后（第五个，末尾）", () => {
    expect(source.indexOf('label: "正文提及"')).toBeGreaterThan(
      source.indexOf("label: `其他关联 · ${otherCount}`"),
    );
  });
});