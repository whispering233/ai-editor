// 容器接线的源码守卫（本仓无 jsdom：行为面只能靠读源码断言；`.test.ts` 不进 typecheck，
// 所以这里可以 import `node:fs` —— 与 `lib/session-status.test.ts` 读组件源码同款）。
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = readFileSync(new URL("./prompt-override-card.tsx", import.meta.url), "utf8");

describe("PromptOverrideCard 容器接线", () => {
  it("早退之前不漏 hooks：数据未到时也要跑同一批 hook（漏了首帧就崩整页）", () => {
    // 2026-12 实测事故：`copyText` 的 useCallback 写在 `if (data === null) return` 之后
    // ⇒ 首帧少跑一个 hook，React 抛「Rendered fewer hooks than expected」，整页变兜底页。
    // SSR 走查只渲染视图层（`PromptOverrideView`），看不到容器里的 hooks 顺序 ⇒ 用源码守卫。
    const container = source.slice(source.indexOf("function PromptOverrideCard"));
    expect(container.length).toBeGreaterThan(0);
    const earlyReturn = container.indexOf("if (data === null) {");
    expect(earlyReturn, "容器应保留 data === null 的早退分支（本守卫不空跑）").toBeGreaterThan(0);
    expect(container.slice(earlyReturn)).not.toMatch(/\buse[A-Z]\w*\(/);
  });
  it("数据源 = 书级端点；无项目 = 空态（不是错误样式）", () => {
    expect(source).toContain("await getProjectPrompts()");
    expect(source).toContain("await saveProjectPrompts(");
    expect(source).toContain("先打开一本书，再编辑本书提示词。");
    expect(source).toContain("NO_PROJECT_OPEN");
  });

  it("换书：按项目 id 重拉，脏稿丢弃时给可见提示（不弹假选择）", () => {
    expect(source).toContain("useProjectStore((s) => s.config?.id ?? null)");
    expect(source).toContain("已切换书籍，未保存的提示词修改已丢弃");
    expect(source).toContain("void load()");
  });

  it("脏态注册离开守卫（叶子注册 useUnsavedGuard；本页无页内切换，不调 confirmLeave）", () => {
    expect(source).toContain("useUnsavedGuard(dirty, confirmDiscard)");
    expect(source).not.toContain("confirmLeave(");
  });

  it("旧配置导入只填草稿：入口按 legacy 可用性渲染，导入本身不写服务端", () => {
    expect(source).toContain("function handleImportLegacy");
    expect(source).toContain("已填入草稿");
    const body = source.slice(source.indexOf("function handleImportLegacy"), source.indexOf("const copyText"));
    expect(body).not.toContain("saveProjectPrompts(");
  });

  it("「恢复默认」是立即落盘的服务端写（不是本地清草稿）", () => {
    expect(source).toContain("async function handleReset");
    expect(source).toContain("await saveProjectPrompts({ enabled: data.enabled, prompts })");
  });

  it("「全部恢复内置」= 整份写入 `prompts: {}`（`enabled` 保留落盘值，不跟着重置）", () => {
    expect(source).toContain("async function handleResetAll");
    expect(source).toContain("await saveProjectPrompts({ enabled: data.enabled, prompts: {} })");
  });

  it("两个恢复按钮共用一条禁用判据：编辑态或 `enabled` 脏时都禁（避免立即落盘与未保存状态互踩）", () => {
    expect(source).toContain("const restoreDisabled = anyEditing || (data !== null && enabled !== data.enabled)");
  });

  it("保存走整份写入（编辑态发草稿、未编辑保留既有覆盖）", () => {
    expect(source).toContain("await saveProjectPrompts({ enabled, prompts })");
    expect(source).toContain("prompts[key] = draft.text");
    expect(source).toContain("prompts[key] = data.prompts[key]");
  });
});
