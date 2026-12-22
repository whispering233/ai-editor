import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const styleNotes = readFileSync(new URL("./StyleNotes.tsx", import.meta.url), "utf8");
const actionFooter = readFileSync(
  new URL("../components/ui/dialog-action-footer.tsx", import.meta.url),
  "utf8",
);
const practiceDetail = readFileSync(new URL("./PracticeDetail.tsx", import.meta.url), "utf8");
const createSampleDialog = readFileSync(
  new URL("../components/practice/create-sample-dialog.tsx", import.meta.url),
  "utf8",
);

describe("作家风格说明页（#/style）的破坏性动作", () => {
  it("导入与恢复预置都先过受控确认框（复用 components/ui/dialog.tsx，不新造浮层）", () => {
    expect(styleNotes).toContain('from "@/components/ui/dialog"');
    expect(styleNotes).toMatch(/setPending\("import"\)/);
    expect(styleNotes).toMatch(/setPending\("reset"\)/);
    expect(styleNotes).toContain("await updatePracticeStylePack(importText)");
  });

  it("确认按钮走 `type=\"primary\" danger`（与删书确认框同口径；`color`+`variant` 会静默忽略 danger 糖）", () => {
    expect(styleNotes).toMatch(/<DialogActionFooter[\s\S]*?danger \/>/);
    expect(actionFooter).toMatch(/<Button\s+type="primary"\s+danger=\{danger\}/);
    expect(styleNotes).not.toMatch(/<Button[^>]*color="danger"[^>]*variant=/);
  });

  it("两个动作各有一句后果声明（用户看得见丢的是什么）", () => {
    expect(styleNotes).toContain("导入会替换当前生效的风格说明，原有内容不再保留。");
    expect(styleNotes).toContain("恢复预置会丢弃当前自定义版本，回到产品预置的风格说明。");
  });

  it("导入走既有文本读取（UTF-8 → GB18030 回落），不自建 FileReader", () => {
    expect(styleNotes).toContain("readTextFile(file)");
    expect(styleNotes).not.toContain("FileReader");
  });
});

describe("作家风格说明页的保存契约", () => {
  it("页内「保存」与全站 `Ctrl/Cmd+S` 走同一个动作，且只在编辑态接快捷键", () => {
    expect(styleNotes).toContain("useSaveShortcut(() => save(), editing)");
    expect(styleNotes).toContain("onSave={() => void save()}");
  });

  it("失败分支返回 `false`（唯一能阻断 Ctrl+S 存档的信号）；空内容不写库（空覆盖等于恢复预置）", () => {
    expect(styleNotes).toMatch(/if \(draft\.trim\(\) === ""\) \{[\s\S]*?return false;/);
    expect(styleNotes).toMatch(/setSaveError\(err instanceof ApiError[\s\S]*?return false;/);
  });

  it("端点调用全部经 lib/api 封装（不自建 fetch）", () => {
    expect(styleNotes).toContain('from "../lib/api"');
    expect(styleNotes).not.toContain("fetch(");
  });
});

describe("新建样本弹窗的导入预填（#/practice）", () => {
  it("文件名预填片段说明时**仅在该字段还为空**的场合（不静默覆盖用户已输入）", () => {
    expect(createSampleDialog).toContain(
      'setExcerptLabel((current) => (current === "" ? plan.excerptLabel : current))',
    );
  });

  it("导入走既有文本读取（UTF-8 → GB18030 回落），不自建 FileReader / file.text()", () => {
    expect(createSampleDialog).toContain("await readTextFile(file)");
    expect(createSampleDialog).not.toContain("FileReader");
    expect(createSampleDialog).not.toContain("file.text()");
  });
});

describe("练习详情页差异（共用断言见 free-pages，两页各自差异在此核对）", () => {
  it("范文样本的帧刷新标识 / 删除动作与文案", () => {
    expect(practiceDetail).toContain("shouldRefreshPracticeCard({");
    expect(practiceDetail).toContain("practiceFeedbackSignalSampleId");
    expect(practiceDetail).toContain('deleteActionTitle: "删除这篇范文样本"');
    expect(practiceDetail).toContain("deleteRequest: (id) => {");
    expect(practiceDetail).toContain("deleteCopySampleProgress(projectId, id)");
    expect(practiceDetail).toContain("return deletePracticeSample(id)");
    expect(practiceDetail).toContain('listPath: "/practice"');
    expect(practiceDetail).not.toContain("fetch(");
    expect(practiceDetail).toContain("范文、我的稿与点评卡会一并删除，不可恢复。");
    expect(practiceDetail).toContain('deleteConfirmTitle: "删除这篇范文样本？"');
  });
});
