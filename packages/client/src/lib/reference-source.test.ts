// 来源卡「存为参考资料」纯逻辑单测（DESIGN.md `chat-source-cards`「动作：存为参考资料」）：
// 载荷投影（名称截断 / 块数组 JSON / 无摘要不带 content）与落库流程（判重门 / 确认门 / 反馈）。
// 流程函数全依赖注入 ⇒ 这里不碰 api / store，也不需要 jsdom。
import { describe, expect, it } from "vitest";
import { MAX_ENTITY_NAME_CHARS, plainTextToParagraphBlocks } from "@whispering233/ai-editor-shared";
import type { ReferenceSourceDraft, SaveReferenceDeps } from "./reference-source";
import { referenceDraftFromCard, saveReferenceFromCard } from "./reference-source";

const card = {
  url: "https://www.example.com/a",
  title: "一篇值得留存的资料",
  summary: "第一行摘要\n第二行摘要",
};

/** 全部依赖的缺省桩（各用例只覆盖关心的那几个） */
function makeDeps(overrides: Partial<SaveReferenceDeps> = {}): SaveReferenceDeps {
  return {
    findExisting: async () => false,
    confirm: async () => true,
    create: async () => ({ id: "ref-1" }),
    toast: () => {},
    notifyDataChanged: () => {},
    ...overrides,
  };
}

/** 记录一次流程里各依赖收到的调用（计数 + 参数即全部断言面） */
function recorder() {
  const log = {
    findExisting: [] as string[],
    confirm: [] as { title: string; description: string }[],
    create: [] as ReferenceSourceDraft[],
    toast: [] as { text: string; kind?: "success" | "error" }[],
    notify: 0,
  };
  return log;
}

describe("referenceDraftFromCard · 载荷投影", () => {
  it("有摘要：分类 material + 来源 = 卡片 url + 正文 = 摘要的段落块数组 JSON 字符串", () => {
    const draft = referenceDraftFromCard(card);
    expect(draft.data.type).toBe("material");
    expect(draft.data.url).toBe("https://www.example.com/a");
    // REST 只收块数组 JSON 字符串（不是 md、不是块对象数组）
    expect(typeof draft.data.content).toBe("string");
    expect(JSON.parse(draft.data.content ?? "")).toEqual(
      plainTextToParagraphBlocks("第一行摘要\n第二行摘要"),
    );
    expect(draft.name).toBe(card.title);
  });

  it("无摘要：只建条目，content 键整个缺席（空串会被服务端 400）", () => {
    const withoutSummary = referenceDraftFromCard({ url: card.url, title: card.title });
    expect("content" in withoutSummary.data).toBe(false);
    // 空白摘要同「无摘要」（空段落块等于把空行写进正文）
    const blankSummary = referenceDraftFromCard({ ...card, summary: "   " });
    expect("content" in blankSummary.data).toBe(false);
  });

  it("超长标题截断后总长（含省略号）不超过 MAX_ENTITY_NAME_CHARS", () => {
    const draft = referenceDraftFromCard({
      ...card,
      title: "长".repeat(MAX_ENTITY_NAME_CHARS + 50),
    });
    expect(draft.name.length).toBeLessThanOrEqual(MAX_ENTITY_NAME_CHARS);
    expect(draft.name.endsWith("…")).toBe(true);
    // 未超长原样不动
    expect(referenceDraftFromCard(card).name.length).toBe(card.title.length);
  });
});

describe("saveReferenceFromCard · 判重与写入", () => {
  it("归一后非空 → 用归一值查重；未命中直接创建，成功 toast + 数据变更信号", async () => {
    const log = recorder();
    await saveReferenceFromCard(
      { ...card, url: "https://www.example.com/a/#片段" },
      makeDeps({
        findExisting: async (url) => {
          log.findExisting.push(url);
          return false;
        },
        create: async (draft) => {
          log.create.push(draft);
          return { id: "ref-1" };
        },
        toast: (text, kind) => {
          log.toast.push({ text, ...(kind === undefined ? {} : { kind }) });
        },
        notifyDataChanged: () => {
          log.notify += 1;
        },
      }),
    );

    // 查重值 = 归一后的来源（去片段、去尾斜杠）
    expect(log.findExisting).toEqual(["https://www.example.com/a"]);
    expect(log.create).toHaveLength(1);
    // 落库来源仍是卡片的原始 url（归一只服务比对）
    expect(log.create[0].data.url).toBe("https://www.example.com/a/#片段");
    expect(log.toast).toEqual([{ text: `已存为参考资料《${card.title}》` }]);
    expect(log.notify).toBe(1);
  });

  it("归一为空不查重（端点把空串当「不过滤」⇒ 问了会误报已存在），直接创建", async () => {
    const log = recorder();
    await saveReferenceFromCard(
      { url: "#只有片段", title: "无来源的资料" },
      makeDeps({
        findExisting: async (url) => {
          log.findExisting.push(url);
          return true;
        },
        confirm: async (options) => {
          log.confirm.push(options);
          return false;
        },
        create: async (draft) => {
          log.create.push(draft);
          return { id: "ref-1" };
        },
      }),
    );

    expect(log.findExisting).toEqual([]);
    expect(log.confirm).toEqual([]);
    expect(log.create).toHaveLength(1);
  });

  it("命中且用户取消 → 不创建、不发信号", async () => {
    const log = recorder();
    await saveReferenceFromCard(
      card,
      makeDeps({
        findExisting: async (url) => {
          log.findExisting.push(url);
          return true;
        },
        confirm: async (options) => {
          log.confirm.push(options);
          return false;
        },
        create: async (draft) => {
          log.create.push(draft);
          return { id: "ref-1" };
        },
        notifyDataChanged: () => {
          log.notify += 1;
        },
      }),
    );

    expect(log.confirm).toHaveLength(1);
    expect(log.confirm[0].title).toBe("该来源已存在");
    expect(log.create).toEqual([]);
    expect(log.notify).toBe(0);
  });

  it("命中且用户确认 → 仍创建（同一来源允许多条摘录）", async () => {
    const log = recorder();
    await saveReferenceFromCard(
      card,
      makeDeps({
        findExisting: async (url) => {
          log.findExisting.push(url);
          return true;
        },
        confirm: async () => true,
        create: async (draft) => {
          log.create.push(draft);
          return { id: "ref-2" };
        },
        notifyDataChanged: () => {
          log.notify += 1;
        },
      }),
    );

    expect(log.create).toHaveLength(1);
    expect(log.notify).toBe(1);
  });

  it("创建失败 → 错误 toast + 不发数据变更信号（可原地再点一次）", async () => {
    const log = recorder();
    await saveReferenceFromCard(
      card,
      makeDeps({
        create: async () => {
          throw new Error("项目未打开");
        },
        toast: (text, kind) => {
          log.toast.push({ text, ...(kind === undefined ? {} : { kind }) });
        },
        notifyDataChanged: () => {
          log.notify += 1;
        },
      }),
    );

    expect(log.toast).toEqual([{ text: "项目未打开", kind: "error" }]);
    expect(log.notify).toBe(0);
  });

  it("判重读失败同样只 toast（非 Error 兜底一句可读文案），不静默写入", async () => {
    const log = recorder();
    await saveReferenceFromCard(
      card,
      makeDeps({
        findExisting: async () => {
          throw "boom";
        },
        create: async (draft) => {
          log.create.push(draft);
          return { id: "ref-3" };
        },
        toast: (text, kind) => {
          log.toast.push({ text, ...(kind === undefined ? {} : { kind }) });
        },
      }),
    );

    expect(log.create).toEqual([]);
    expect(log.toast).toEqual([{ text: "保存失败，请重试", kind: "error" }]);
  });
});