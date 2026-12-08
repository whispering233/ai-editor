// 分词 + 清洗管线单测（口径：docs/design/80-text-analysis.md §3.3）
//
// 规则断言一律作用在**构造词**上（`isDroppedPlainWord`），不拿 ICU 当前切出的某个具体碎片当锚点
// —— ICU 词典随运行时升级会静默改切片，锚在切片上的测试会假红 / 假绿。

import { describe, expect, it } from "vitest";
import { buildEntityDictionary } from "@whispering233/ai-editor-shared";
import { KEEP_WORDS_SET } from "./stopwords.js";
import { isDroppedPlainWord, tokenizeText } from "./tokenize.js";

describe("isDroppedPlainWord（L2.5 → L7）", () => {
  it("保留词白名单 11 个全部存活（优先于停用词表与首尾功能字规则）", () => {
    const keep = ["了解", "目的", "的确", "着火", "过道", "地牢", "得手", "白发", "门把手", "似的", "行李"];
    expect([...KEEP_WORDS_SET].sort()).toEqual([...keep].sort());
    for (const word of keep) expect(isDroppedPlainWord(word), word).toBe(false);
  });

  it("首 / 尾功能字碎片丢弃（了三 / 下了 / 快得）", () => {
    for (const word of ["了三", "下了", "快得", "着过", "过地"]) {
      expect(isDroppedPlainWord(word), word).toBe(true);
    }
  });

  it("单字 / 纯 ASCII / 停用词丢弃", () => {
    for (const word of ["的", "剑", "123", "Hello", "HTML5", "说道", "心中", "不由得", "微微", "顿时"]) {
      expect(isDroppedPlainWord(word), word).toBe(true);
    }
  });

  it("全部字符都是功能字 / 数词的串丢弃（了他 / 两一）", () => {
    for (const word of ["了他", "两一", "了三"]) expect(isDroppedPlainWord(word), word).toBe(true);
  });

  it("自定义两表压过内置规则：停用词可丢白名单词，保留词同词冲突时赢", () => {
    const stop = new Set(["了解"]);
    const keep = new Set(["了解"]);
    expect(isDroppedPlainWord("了解")).toBe(false); // 内置白名单
    expect(isDroppedPlainWord("了解", { stopwords: stop })).toBe(true); // 用户显式丢
    expect(isDroppedPlainWord("了解", { stopwords: stop, keepWords: keep })).toBe(false); // 保留词赢
    expect(isDroppedPlainWord("剑", { keepWords: new Set(["剑"]) })).toBe(false); // 单字也能被显式救回
  });

  it("普通实词保留（不受规则误伤）", () => {
    for (const word of ["声音", "骨笛", "残卷", "月光", "推开门"]) {
      expect(isDroppedPlainWord(word), word).toBe(false);
    }
  });
});

describe("tokenizeText 的选项（自定义两表 + 专有词豁免）", () => {
  const dictionary = buildEntityDictionary([{ name: "沈停云" }, { name: "顾明", alias: "小明" }]);
  const wordsOf = (text: string, options?: Parameters<typeof tokenizeText>[2]): string[] =>
    tokenizeText(text, dictionary, options).map((token) => token.word);

  it("自定义停用词可以杀掉实体词（实体豁免被用户显式名单压过）", () => {
    expect(wordsOf("沈停云来了")).toContain("沈停云");
    expect(wordsOf("沈停云来了", { stopwords: new Set(["沈停云"]) })).not.toContain("沈停云");
  });

  it("entityExempt = false：实体 token 仍标 entity，但按普通词过一遍规则", () => {
    const tokens = tokenizeText("顾明", dictionary, { entityExempt: false });
    expect(tokens).toContainEqual({ word: "顾明", kind: "entity" });
  });
});

describe("tokenizeText（实体覆盖 + 分词）", () => {
  it("实体名整词命中且 kind=entity；周边文本仍走分词", () => {
    const dict = buildEntityDictionary([{ name: "沈停云" }]);
    const tokens = tokenizeText("沈停云推开门。", dict);
    expect(tokens[0]).toEqual({ word: "沈停云", kind: "entity" });
    expect(tokens.length).toBeGreaterThan(1); // 其余片段仍由分词器产出
    expect(tokens.every((token) => token.word.length >= 2)).toBe(true);
    expect(tokens.filter((token) => token.kind === "entity")).toHaveLength(1);
  });

  it("实体词豁免停用词表（名字本身是停用词也照常出）", () => {
    const dict = buildEntityDictionary([{ name: "可以" }]);
    const tokens = tokenizeText("可以可以", dict);
    expect(tokens).toEqual([
      { word: "可以", kind: "entity" },
      { word: "可以", kind: "entity" },
    ]);
  });

  it("最长优先 + 不重叠：长名吃掉短名（词条等级 不被拆成 词条 + 等级）", () => {
    const dict = buildEntityDictionary([{ name: "词条" }, { name: "词条等级" }]);
    const tokens = tokenizeText("词条等级", dict);
    expect(tokens).toEqual([{ word: "词条等级", kind: "entity" }]);
  });

  it("空文本 → 空结果；空词典 → 纯分词（单字全被丢）", () => {
    const empty = buildEntityDictionary([]);
    expect(tokenizeText("", empty)).toEqual([]);
    expect(tokenizeText("他他", empty)).toEqual([]); // 单字一律丢
  });

  it("未建档的自造复合词不在词典时不报错（按 ICU 结果走，可能被切成两半）", () => {
    const dict = buildEntityDictionary([{ name: "无相塔" }]);
    const tokens = tokenizeText("无相塔外", dict);
    expect(tokens[0]).toEqual({ word: "无相塔", kind: "entity" });
    expect(tokens.every((token) => token.word.length >= 2)).toBe(true);
  });
});
