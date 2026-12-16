import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const free = readFileSync(new URL("./Free.tsx", import.meta.url), "utf8");
const freeDetail = readFileSync(new URL("./FreeDetail.tsx", import.meta.url), "utf8");
const shared = readFileSync(new URL("./practice-detail-shared.tsx", import.meta.url), "utf8");
const createPieceDialog = readFileSync(
  new URL("../components/practice/create-piece-dialog.tsx", import.meta.url),
  "utf8",
);

function positions(source: string, fragments: string[]): number[] {
  return fragments.map((fragment) => {
    const index = source.indexOf(fragment);
    expect(index, fragment).toBeGreaterThan(-1);
    return index;
  });
}

describe("「让 AI 出题」链路（#/free 页头按钮）", () => {
  it("建空题行 → 发触发消息（带篇 id）→ 落点该篇详情：三步齐备且顺序不得颠倒", () => {
    const order = positions(free, [
      'createPracticePiece({ topic_source: "ai" })',
      "sendMessage(FREE_TOPIC_MESSAGE, { practice_free_piece_id: piece.id })",
      "navigate(`/free/${piece.id}`)",
    ]);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it("建行成功即跳详情（题目由 `tool_execution_end` 帧驱动重拉，列表页不订阅帧）；失败只提示不跳", () => {
    const order = positions(free, [
      "navigate(`/free/${piece.id}`)",
      'showToast(err instanceof ApiError ? err.message : "创建失败，请重试", "error")',
    ]);
    expect(order[0]).toBeLessThan(order[1]);
  });
});

describe("新建题目提交（自拟题弹窗 → 重拉列表）", () => {
  it("提交走 `topic_source: \"user\"` 且题目 trim 非空（空题在框内拦下，不发请求）", () => {
    const order = positions(createPieceDialog, [
      'if (trimmedTopic === "") {',
      "setTopicError(\"请填写题目\");",
      "await createPracticePiece({",
      'topic_source: "user",',
    ]);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it("创建成功后关窗 + 回调调用方重拉（不做乐观更新）", () => {
    expect(createPieceDialog).toContain("onCreated();");
    expect(free).toContain("onCreated={reload}");
  });
});

describe("`PRACTICE_NOT_FOUND` → 整页 404 态（读失败与写失败两条路径）", () => {
  it("详情加载失败：`PRACTICE_NOT_FOUND` 走 `FreePieceMissing`，其余走错误条 + 重试", () => {
    const order = positions(shared, [
      'const missing = loadError?.code === "PRACTICE_NOT_FOUND";',
      "if (missing) return <>{renderMissing()}</>;",
      "renderLoadFailure({ message: loadError.message",
    ]);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(freeDetail).toContain("renderMissing={() => <FreePieceMissing />}");
    expect(freeDetail).toContain("<FreeLoadFailure message={message} onRetry={onRetry} />");
  });

  it("保存失败（篇被别处删掉）：同样落到 404 态——清详情 + 置 loadError，不留错误条", () => {
    const order = positions(shared, [
      'if (failure.code === "PRACTICE_NOT_FOUND") {',
      "setDetail(null);",
      "setLoadError(failure);",
      "setSaveError(failure.message);",
    ]);
    expect(order[0]).toBeLessThan(order[3]);
  });
});

describe("「让 AI 点评」的 canReview 接线（FreeDetail 容器 → 展示层）", () => {
  it("可点性取共用谓词 `canRequestPracticeReview(detail, draft)`（不另写一份判定）", () => {    expect(freeDetail).toContain("canReview={canRequestPracticeReview(detail, draft)}");
    expect(freeDetail).toContain("canRequestPracticeReview");
  });

  it("点评与出题都发**普通用户消息**（带 `practice_free_piece_id`），文案取常量", () => {
    expect(freeDetail).toContain("{ practice_free_piece_id: pieceId }");
    expect(freeDetail).toContain("onRequestReview={() => request(FREE_REVIEW_MESSAGE)}");
    expect(freeDetail).toContain("onRequestTopic={() => request(FREE_TOPIC_MESSAGE)}");
  });
});

describe("自由练习详情容器的两条接线（帧刷新 / 保存失败信号）", () => {
  it("点评 / 出题帧刷新：本篇的新帧才重拉，且首帧守卫 ref 已同步当前序号", () => {
    expect(shared).toContain("useRef<number | null>(detailsSeq)");
    expect(shared).toContain("!config.shouldRefresh({");
    expect(shared).toContain("void refreshDetail();");
    expect(freeDetail).toContain("shouldRefreshFreePiece({");
    expect(freeDetail).toContain("freePracticeSignalPieceId");
  });

  it("保存失败必须把 `false` 原样传回快捷键（写成 `() => void saveDraft()` 会让存档不再被阻断）", () => {
    expect(shared).toMatch(/async function saveDraft\(\): Promise<boolean>/);
    expect(shared).toContain("useSaveShortcut(() => saveDraft(), detail !== null)");
  });
});

describe("自由练习详情页的删除入口（不可恢复 → 确认框必须写后果）", () => {
  it("页头按钮 = `color=\"danger\" variant=\"text\"`（`danger` 糖与 `color` 同给会被忽略）+ 可读文案", () => {
    expect(shared).toMatch(/color="danger"\s+variant="text"/);
    expect(shared).toContain("title={config.deleteActionTitle}");
    expect(shared).toContain("aria-label={config.deleteActionTitle}");
    expect(shared).toContain("icon={<DeleteOutlined />}");
    expect(freeDetail).toContain('deleteActionTitle: "删除这篇自由练习"');
  });

  it("删除经 lib/api 封装 + 复用 ConfirmDialog（不新造浮层），成功回列表", () => {
    expect(freeDetail).toContain("deleteRequest: deletePracticePiece");
    expect(freeDetail).toContain('from "../lib/api"');
    expect(freeDetail).toContain('listPath: "/free"');
    expect(shared).toContain("await config.deleteRequest(config.entityId);");
    expect(shared).toContain('from "../components/outline/dialogs"');
    expect(shared).toContain('showToast("已删除")');
    expect(shared).toContain("navigate(config.listPath)");
    expect(freeDetail).not.toContain("fetch(");
    expect(shared).not.toContain("fetch(");
  });

  it("确认框写明不可恢复（物理删，不进回收站）", () => {
    expect(freeDetail).toContain("题目、我的稿与点评卡会一并删除，不可恢复。");
    expect(freeDetail).toContain('deleteConfirmTitle: "删除这篇自由练习？"');
    expect(shared).toContain('confirmLabel="删除"');
  });
});
