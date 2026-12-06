// 会话列表失败态接线守卫（源码扫描）：仓内无 jsdom，弹层内容（rc-trigger 不开不渲染）测不到——
// 失败面的承载方式用扫描守住（同 `pages/hook-panel-wiring.test.ts` 的既有做法）。
// 纯判定（空数组 / 占位项 disabled）由 `chat-panel.test.tsx` 的 `sessionItems` 用例覆盖；
// 本文件只守四条**接线**：
// ① 会话项的 `onActiveChange` 不再认失败项哨兵 key（失败不再是可点列表项）
// ② 失败面落在弹层内 = `ErrorBanner` + `onRetry` 就地重拉（有键盘可达的真按钮）
// ③ 标题行刷新钮（弹层关着时的失败信号）带可读标签，且在途时 disabled（不被静默吞掉）
// ④ 失败项哨兵常量已删：全仓 0 命中（防它复活成死常量）
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/** client `src` 根（本文件在 src/components/chat 下）；`URL.pathname` 在 Windows 上是 `/C:/…`，必须转平台路径 */
const SRC = fileURLToPath(new URL("../..", import.meta.url));
const PANEL = "components/chat/ChatPanel.tsx";

/** 已删哨兵常量的名字：**拼出来不写字面量**，否则本守卫自己就成了全仓唯一命中（见 ④） */
const DEAD_ERROR_ITEM_KEY = ["SESSION", "ERROR", "ITEM", "KEY"].join("_");

/** 去掉注释行（`//` / `*` / `/*` 开头）——注释里提到函数名 / 常量名不算接线 */
function code(source: string): string {
  return source
    .split("\n")
    .filter((line) => !/^\s*(\/\/|\/\*|\*)/.test(line))
    .join("\n");
}

const panel = code(readFileSync(join(SRC, PANEL), "utf8"));

/** 弹层 JSX 区间（`popupRender` 起，到 Dropdown 组件闭合为止） */
const POPUP_START = "popupRender={() => (";
const popup = panel.slice(
  panel.indexOf(POPUP_START),
  panel.indexOf("</AntDropdown>", panel.indexOf(POPUP_START)),
);
/** 触发器之后的兄弟节点（新会话钮 / 失败态重试钮 / 关闭钮） */
const afterDropdown = panel.slice(panel.indexOf("</AntDropdown>"));

describe("会话列表失败态接线（源码扫描）", () => {
  it("① 会话项不再认失败项哨兵 key：`onActiveChange` 只管切会话 + 关弹层", () => {
    const start = panel.indexOf("onActiveChange={(key) => {");
    expect(start).toBeGreaterThan(-1);
    const body = panel.slice(start, panel.indexOf("}}", start));
    expect(body).toContain("setCurrentSession(key);");
    expect(body).not.toContain(DEAD_ERROR_ITEM_KEY);
    expect(body).not.toContain("loadSessions");
  });

  it("② 失败面在弹层内：`sessionsError !== null` 之后是 ErrorBanner + onRetry 重拉", () => {
    // 弹层根 = 列向容器（错误条挂在 Conversations 之下，不盖住列表）
    expect(popup).toContain('<div className="flex flex-col gap-2">');
    // 列表项唯一来源仍是 sessionItems（没在这里另造失败占位项）
    expect(popup).toContain("items={conversationItems}");
    // 错误条挂载条件 = store 的失败态（不是 `sessions === null`——那同时是「未加载」）
    const gate = popup.indexOf("sessionsError !== null");
    expect(gate).toBeGreaterThan(-1);
    expect(popup.indexOf("<ErrorBanner", gate)).toBeGreaterThan(gate);
    expect(popup).toContain('message="会话列表加载失败"');
    expect(popup).toContain("onRetry={() => void loadSessions()}");
  });

  it("③ 标题行刷新钮：可读标签 + 在途 disabled（避免被 store 重入保护静默吞掉）", () => {
    const gate = afterDropdown.indexOf("sessionsError !== null");
    const labelAt = afterDropdown.indexOf('aria-label="重新加载会话列表"');
    expect(gate).toBeGreaterThan(-1);
    // 只在失败态才现（弹层关着时它也是失败信号）
    expect(labelAt).toBeGreaterThan(gate);
    // 同一颗按钮：gate → label 之间是 size / disabled / onClick
    const button = afterDropdown.slice(gate, labelAt);
    expect(button).toContain("disabled={disabled || sessionsLoading}");
    expect(button).toContain("onClick={() => void loadSessions()}");
    // `aria-label` 与 `title` 同文案（图标钮没有可见文字，两者都要）
    expect(afterDropdown.slice(labelAt)).toContain('title="重新加载会话列表"');
  });

  it("④ 失败项哨兵常量已删：全仓 0 命中（防死常量复活）", () => {
    const files = readdirSync(SRC, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && /\.tsx?$/.test(entry.name))
      .map((entry) => join(entry.parentPath, entry.name));
    expect(files.length).toBeGreaterThan(100); // 扫描面健全（路径解析错了会静默 0 命中）
    expect(files.filter((file) => readFileSync(file, "utf8").includes(DEAD_ERROR_ITEM_KEY))).toEqual([]);
    // 另两个占位项 key 仍在用（删错了这里会立刻红）
    expect(panel).toContain("SESSION_EMPTY_ITEM_KEY");
    expect(panel).toContain("SESSION_LOADING_ITEM_KEY");
  });
});

// ============ 正文动作条与剪贴板单源（2026-12） ============

describe("正文动作条与剪贴板单源（源码扫描）", () => {
  const CLIPBOARD = "lib/clipboard.ts";
  const DEBUG_FILES = [
    "components/debug/context-inspector.tsx",
    "components/debug/prompt-override-card.tsx",
  ];

  it("复制动作条：原始 content + chat-copy 同槽位 key + 可访问名", () => {
    expect(panel).toContain("copyText(content)");
    expect(panel).toContain('"chat-copy"');
    expect(panel).toContain('aria-label="复制正文"');
  });

  it("工具行可访问名带中文状态（不是只靠英文图标名）", () => {
    expect(panel).toContain("aria-label={`调用了 ${toolName}，${toolStatusLabel(status)}`}");
  });

  it("剪贴板写入单源：只有 lib/clipboard.ts 直接摸 navigator.clipboard", () => {
    const clipboard = code(readFileSync(join(SRC, CLIPBOARD), "utf8"));
    expect(clipboard).toContain("clipboard.writeText");

    for (const rel of [PANEL, ...DEBUG_FILES]) {
      const source = code(readFileSync(join(SRC, rel), "utf8"));
      expect(source).not.toContain("navigator.clipboard");
      expect(source).toContain("copyText(");
    }
  });
});
