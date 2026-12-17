import { renderHtml } from "../../test-fixtures";
import { describe, expect, it } from "vitest";
import { MAX_PRACTICE_BRIEF_CHARS, MAX_PRACTICE_TOPIC_CHARS } from "@whispering233/ai-editor-shared";
import { CreatePieceFormBody } from "./create-piece-dialog";
import {
  MAX_PRACTICE_EXCERPT_LABEL_CHARS,
  MAX_PRACTICE_SAMPLE_CHARS,
  PRACTICE_OTHER_WORK_LABEL,
} from "@whispering233/ai-editor-shared";
import {
  CreateSampleFormBody,
  planSampleImport,
  sampleExcerptLabelFromFileName,
} from "./create-sample-dialog";

function render(overrides: Partial<Parameters<typeof CreateSampleFormBody>[0]> = {}): string {
  return renderHtml(
    <CreateSampleFormBody
      workOptions={[
        { value: "dragon-raja", label: "龙族" },
        { value: "", label: PRACTICE_OTHER_WORK_LABEL },
      ]}
      workId=""
      onWorkIdChange={() => {}}
      excerptLabel="迎着阳光盛大逃亡"
      onExcerptLabelChange={() => {}}
      text="路明非站在走廊尽头。"
      onTextChange={() => {}}
      textError={null}
      importError={null}
      onImportClick={() => {}}
      submitting={false}
      submitError={null}
      onSubmit={() => {}}
      onCancel={() => {}}
      {...overrides}
    />,
  );
}

describe("CreateSampleFormBody（新建范文样本弹窗内容体）", () => {
  it("字段 = 关联作品 + 片段说明 + 范文 + 导入按钮 + 页脚 [取消][创建]", () => {
    const html = render();
    expect(html).toContain("关联作品");
    expect(html).toContain("片段说明");
    expect(html).toContain("范文");
    expect(html).toContain("导入文本文件");
    expect(html).toMatch(/取\s*消/);
    expect(html).toMatch(/创\s*建/);
  });

  it("字段已去掉「来源说明」（归属由关联作品承载）", () => {
    expect(render()).not.toContain("来源说明");
  });

  it("上限取自 shared 常量：maxLength 与提示数字同源（不复述数字）", () => {
    const html = render();
    expect(html).toContain(`maxLength="${MAX_PRACTICE_EXCERPT_LABEL_CHARS}"`);
    expect(html).toContain(`maxLength="${MAX_PRACTICE_SAMPLE_CHARS}"`);
    expect(html).toContain(`最多 ${MAX_PRACTICE_SAMPLE_CHARS} 字`);
  });

  it("缺范文可内联报错（SSR 注入可见；片段说明由 maxLength 收口，无错误态）", () => {
    const html = render({ textError: "请粘贴或导入范文" });
    expect(html).toContain("请粘贴或导入范文");
    expect(render()).not.toContain("请粘贴或导入范文");
  });

  it("关联作品默认「其他」真被 Select 选中（选中项 = shared 兜底文案，不手抄字面量）", () => {
    const html = render();
    expect(html).toMatch(
      new RegExp(`ant-select-content-has-value"[^>]*>${PRACTICE_OTHER_WORK_LABEL}<`),
    );
  });

  it("导入失败文案与正文错误互斥（同一位置三态：正文错 > 导入错 > 上限提示）", () => {
    const importError = "文件太长（120000 字，最多 100000 字），请先裁剪再导入";
    expect(render({ importError })).toContain(importError);
    expect(render({ importError, textError: "请粘贴或导入范文" })).not.toContain(importError);
  });

  it("提交失败提示留在框内（服务端 message 透传，不吞错）", () => {
    expect(render({ submitError: "参数校验失败" })).toContain("参数校验失败");
  });
});

describe("sampleExcerptLabelFromFileName（导入时预填片段说明）", () => {
  it("去掉最后一个扩展名；无扩展名原样", () => {
    expect(sampleExcerptLabelFromFileName("迎着阳光盛大逃亡.txt")).toBe("迎着阳光盛大逃亡");
    expect(sampleExcerptLabelFromFileName("龙族三.md")).toBe("龙族三");
    expect(sampleExcerptLabelFromFileName("龙族三")).toBe("龙族三");
    expect(sampleExcerptLabelFromFileName("weird.tar.gz")).toBe("weird.tar");
  });

  it("超上限按上限裁（与控件 maxLength 同一常量，不超出输入上限）", () => {
    const long = `${"字".repeat(MAX_PRACTICE_EXCERPT_LABEL_CHARS + 20)}.txt`;
    expect(sampleExcerptLabelFromFileName(long)).toHaveLength(MAX_PRACTICE_EXCERPT_LABEL_CHARS);
  });
});

describe("planSampleImport（导入落地判定：不静默截断）", () => {
  const ok = "路明非站在走廊尽头。";

  it("正常：正文原样 + 文件名预填片段说明", () => {
    expect(planSampleImport("迎着阳光盛大逃亡.txt", ok)).toEqual({
      action: "apply",
      excerptLabel: "迎着阳光盛大逃亡",
      text: ok,
    });
  });

  it("空文件 / 纯空白 → 报错（不落地空范文）", () => {
    for (const text of ["", "   ", "\n\t"]) {
      const plan = planSampleImport("空.txt", text);
      expect(plan.action).toBe("error");
    }
  });

  it("超上限 → 报错并**丢弃这次导入**（绝不截断后落地）", () => {
    const tooLong = "字".repeat(MAX_PRACTICE_SAMPLE_CHARS + 1);
    const plan = planSampleImport("长.txt", tooLong);
    expect(plan.action).toBe("error");
    if (plan.action === "error") {
      expect(plan.message).toContain(String(MAX_PRACTICE_SAMPLE_CHARS));
      expect(plan.message).toContain(String(tooLong.length));
    }
  });

  it("恰好上限 → 通过（边界不误伤）", () => {
    const atLimit = "字".repeat(MAX_PRACTICE_SAMPLE_CHARS);
    expect(planSampleImport("满.txt", atLimit)).toEqual({
      action: "apply",
      excerptLabel: "满",
      text: atLimit,
    });
  });
});

function buttonTag(html: string, label: string): string {
  const match = new RegExp(`<button[^>]*>(?:(?!</button>)[\\s\\S])*?${label}`).exec(html);
  expect(match, label).not.toBeNull();
  const tag = match?.[0] ?? "";
  return tag.slice(0, tag.indexOf(">"));
}

function renderPiece(overrides: Partial<Parameters<typeof CreatePieceFormBody>[0]> = {}): string {
  return renderHtml(
    <CreatePieceFormBody
      topic="写一段雨夜的告别"
      onTopicChange={() => {}}
      brief="三百字以内"
      onBriefChange={() => {}}
      topicError={null}
      submitting={false}
      submitError={null}
      onSubmit={() => {}}
      onCancel={() => {}}
      {...overrides}
    />,
  );
}

describe("CreatePieceFormBody（新建题目弹窗内容体）", () => {
  it("字段 = 题目（必填）+ 写作要求（可空）+ 页脚 [取消][创建]", () => {
    const html = renderPiece();
    expect(html).toContain("题目");
    expect(html).toContain("写作要求");
    expect(html).toMatch(/取\s*消/);
    expect(html).toMatch(/创\s*建/);
  });

  it("没有「让 AI 出题」按钮：空题行走列表页页头（本表单只服务用户自拟题）", () => {
    expect(renderPiece()).not.toContain("让 AI 出题");
  });

  it("上限取自 shared 常量：maxLength 与提示数字同源（不复述数字）", () => {
    const html = renderPiece();
    expect(html).toContain(`maxLength="${MAX_PRACTICE_TOPIC_CHARS}"`);
    expect(html).toContain(`maxLength="${MAX_PRACTICE_BRIEF_CHARS}"`);
    expect(html).toContain(`最多 ${MAX_PRACTICE_TOPIC_CHARS} 字`);
    expect(html).toContain(`最多 ${MAX_PRACTICE_BRIEF_CHARS} 字`);
  });

  it("写作要求是 TextArea、题目是单行 input（形态差异对应「可空 / 必填」）", () => {
    const html = renderPiece();
    expect(html.match(/<textarea/g)).toHaveLength(1);
    expect(html.match(/<input/g)).toHaveLength(1);
  });

  it("题目为空的内联错误可见（提交前的必填校验落在框下）", () => {
    const html = renderPiece({ topic: "", topicError: "请填写题目" });
    expect(html).toContain("请填写题目");
  });

  it("服务端 / 网络失败留在框内可读（不静默）", () => {
    expect(renderPiece({ submitError: "用户自拟题目不能为空" })).toContain("用户自拟题目不能为空");
  });

  it("提交中：取消禁用 + 创建按钮进入 loading（两者都点不动，防重复提交）", () => {
    const html = renderPiece({ submitting: true });
    expect(buttonTag(html, "取\\s*消")).toContain("disabled");
    expect(buttonTag(html, "创\\s*建")).toContain("ant-btn-loading");
  });
});
