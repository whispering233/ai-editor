import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const styleNotes = readFileSync(new URL("./StyleNotes.tsx", import.meta.url), "utf8");
const actionFooter = readFileSync(
  new URL("../components/ui/dialog-action-footer.tsx", import.meta.url),
  "utf8",
);
const practiceDetail = readFileSync(new URL("./PracticeDetail.tsx", import.meta.url), "utf8");
const shared = readFileSync(new URL("./practice-detail-shared.tsx", import.meta.url), "utf8");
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

describe("练习详情容器的两条接线（帧刷新 / 保存失败信号）", () => {
  it("点评卡刷新：本样本的新帧才重拉，且首帧守卫 ref 已同步当前序号", () => {
    expect(shared).toContain("useRef<number | null>(detailsSeq)");
    expect(shared).toContain("!config.shouldRefresh({");
    expect(shared).toContain("void refreshDetail();");
    expect(practiceDetail).toContain("shouldRefreshPracticeCard({");
    expect(practiceDetail).toContain("practiceFeedbackSignalSampleId");
  });

  it("保存失败必须把 `false` 原样传回快捷键（写成 `() => void saveDraft()` 会让存档不再被阻断）", () => {
    expect(shared).toMatch(/async function saveDraft\(\): Promise<boolean>/);
    expect(shared).toContain("useSaveShortcut(() => saveDraft(), detail !== null)");
  });
});

describe("练习详情页的删除入口（不可恢复 → 确认框必须写后果）", () => {
  it("页头按钮 = `color=\"danger\" variant=\"text\"`（`danger` 糖与 `color` 同给会被忽略）+ 可读文案", () => {
    expect(shared).toMatch(/color="danger"\s+variant="text"/);
    expect(shared).toContain("title={config.deleteActionTitle}");
    expect(shared).toContain("aria-label={config.deleteActionTitle}");
    expect(shared).toContain("icon={<DeleteOutlined />}");
    expect(practiceDetail).toContain('deleteActionTitle: "删除这篇范文样本"');
  });

  it("删除经 lib/api 封装 + 复用 ConfirmDialog（不新造浮层），成功回列表", () => {
    expect(practiceDetail).toContain("deleteRequest: deletePracticeSample");
    expect(practiceDetail).toContain('from "../lib/api"');
    expect(practiceDetail).toContain('listPath: "/practice"');
    expect(shared).toContain("await config.deleteRequest(config.entityId);");
    expect(shared).toContain('from "../components/outline/dialogs"');
    expect(shared).toContain('showToast("已删除")');
    expect(shared).toContain("navigate(config.listPath)");
    expect(practiceDetail).not.toContain("fetch(");
    expect(shared).not.toContain("fetch(");
  });

  it("确认框写明不可恢复（物理删，不进回收站）", () => {
    expect(practiceDetail).toContain("范文、我的稿与点评卡会一并删除，不可恢复。");
    expect(practiceDetail).toContain('deleteConfirmTitle: "删除这篇范文样本？"');
    expect(shared).toContain('confirmLabel="删除"');
  });
});
