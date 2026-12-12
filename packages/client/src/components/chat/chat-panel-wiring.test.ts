import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC = fileURLToPath(new URL("../..", import.meta.url));
const PANEL = "components/chat/ChatPanel.tsx";

const DEAD_ERROR_ITEM_KEY = ["SESSION", "ERROR", "ITEM", "KEY"].join("_");

function code(source: string): string {
  return source
    .split("\n")
    .filter((line) => !/^\s*(\/\/|\/\*|\*)/.test(line))
    .join("\n");
}

const panel = code(readFileSync(join(SRC, PANEL), "utf8"));

const POPUP_START = "popupRender={() => (";
const popup = panel.slice(
  panel.indexOf(POPUP_START),
  panel.indexOf("</AntDropdown>", panel.indexOf(POPUP_START)),
);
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
    expect(popup).toContain('<div className="flex flex-col gap-2">');
    expect(popup).toContain("items={conversationItems}");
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
    expect(labelAt).toBeGreaterThan(gate);
    const button = afterDropdown.slice(gate, labelAt);
    expect(button).toContain("disabled={disabled || sessionsLoading}");
    expect(button).toContain("onClick={() => void loadSessions()}");
    expect(afterDropdown.slice(labelAt)).toContain('title="重新加载会话列表"');
  });

  it("④ 失败项哨兵常量已删：全仓 0 命中（防死常量复活）", () => {
    const files = readdirSync(SRC, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && /\.tsx?$/.test(entry.name))
      .map((entry) => join(entry.parentPath, entry.name));
    expect(files.length).toBeGreaterThan(100);
    expect(files.filter((file) => readFileSync(file, "utf8").includes(DEAD_ERROR_ITEM_KEY))).toEqual([]);
    expect(panel).toContain("SESSION_EMPTY_ITEM_KEY");
    expect(panel).toContain("SESSION_LOADING_ITEM_KEY");
  });
});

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
