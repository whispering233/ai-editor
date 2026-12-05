// 调试页「提示词」卡的 SSR 走查（仓内无 jsdom ⇒ 只渲染纯展示层 `PromptOverrideView`，
// 请求与状态机由容器 `PromptOverrideCard` 承担）。契约 = docs/ui/DESIGN.md `debug-page`：
// 只读态 / 编辑态分离、「自定义」显式动作、「恢复默认」恒显示（未覆盖时禁用）、脏才可保存、坏文件报警。
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// x-markdown 的 CJS lib 包内 require css，vitest node 直跑会 SyntaxError——mock 为纯文本渲染
// （真实渲染路径由 vite build 与浏览器核对，先例见 `chat-panel.test.tsx` / `author-intro.test.tsx`）
vi.mock("@ant-design/x-markdown", () => ({
  default: ({ children }: { children?: string }) => children ?? null,
}));
import type { PromptKey } from "@whispering233/ai-editor-shared";
import type { ProjectPromptsPayload } from "../../lib/api";
import { PromptOverrideView, sourceLabel, type KeyDraft } from "./prompt-override-card";

const BUILTIN = {
  novel: "内置小说提示词 NOVEL_BUILTIN",
  practice: "内置练习提示词",
  deduction: "内置推演提示词",
  completion: "内置补全提示词",
};

const KEYS: PromptKey[] = ["novel", "deduction", "completion"];

const DATA: ProjectPromptsPayload = {
  enabled: true,
  fileStatus: "ok",
  maxChars: 8000,
  keys: KEYS,
  builtin: BUILTIN,
  prompts: {},
};

interface ViewOptions {
  active?: PromptKey;
  draft?: KeyDraft;
  dirty?: boolean;
  saving?: boolean;
  saveError?: string | null;
  restoreDisabled?: boolean;
  legacyAvailable?: boolean;
  view?: "rendered" | "raw";
  diffOpen?: boolean;
  overrides?: Partial<ProjectPromptsPayload>;
}

/** 渲染视图（SSR 在相邻文本节点间插 `<!-- -->`，断言前归一掉） */
function render(options: ViewOptions = {}): string {
  const data: ProjectPromptsPayload = { ...DATA, ...options.overrides };
  const overrideCount = data.keys.filter((key) => data.prompts[key] !== undefined).length;
  return renderToString(
    <PromptOverrideView
      data={data}
      enabled={data.enabled}
      active={options.active ?? "novel"}
      draft={options.draft}
      dirty={options.dirty ?? false}
      saving={options.saving ?? false}
      saveError={options.saveError ?? null}
      overridden={data.prompts[options.active ?? "novel"] !== undefined}
      overrideCount={overrideCount}
      restoreDisabled={options.restoreDisabled ?? false}
      legacyAvailable={options.legacyAvailable ?? false}
      view={options.view ?? "rendered"}
      diffOpen={options.diffOpen ?? false}
      onEnabledChange={() => {}}
      onActiveChange={() => {}}
      onViewChange={() => {}}
      onToggleDiff={() => {}}
      onStartEditing={() => {}}
      onCancelEditing={() => {}}
      onTextChange={() => {}}
      onSave={() => {}}
      onResetRequest={() => {}}
      onResetAllRequest={() => {}}
      onImportLegacy={() => {}}
      onCopyCurrent={() => {}}
      onCopyBuiltin={() => {}}
    />,
  ).replace(/<!--[^>]*-->/g, "");
}

/** 含指定文案的按钮起始标签（antd 两字按钮会插空格：`保 存` / `恢 复 默 认`） */
function buttonTag(html: string, label: string): string {
  const pattern = new RegExp(label.split("").join("\\s*"));
  const match = pattern.exec(html);
  expect(match, `按钮「${label}」应存在`).not.toBeNull();
  return html.slice(0, match!.index).split("<button").pop() ?? "";
}

/** 提示词文本框（唯一的 textarea 带 aria-label；弹窗不在本视图内） */
function textareaTag(html: string): string {
  const match = /<textarea[^>]*aria-label="[^"]+提示词"[^>]*>/.exec(html);
  expect(match).not.toBeNull();
  return match![0];
}

describe("PromptOverrideView · 只读态", () => {
  it("无覆盖：默认「排版」视图展示内置原文 + 「自定义」，不再有只读 TextArea", () => {
    const html = render();
    expect(html).toContain("NOVEL_BUILTIN");
    expect(html).toContain("内置");
    expect(html).toContain("自定义");
    // 只读面 = 排版/原文两档，TextArea 只出现在编辑态（AGENTS.md 的 text-block 口径）
    expect(html).not.toContain("<textarea");
    expect(html).not.toContain("与内置对比");
  });

  it("「原文」视图走 TextBlock（行号 + 换行开关），切换只影响展示", () => {
    const html = render({ view: "raw" });
    expect(html).toContain("whitespace-pre-wrap");
    expect(html).toContain("换行");
    expect(html).toContain("NOVEL_BUILTIN");
  });

  it("无覆盖时「恢复默认」**仍然渲染**但禁用（以前隐藏 ⇒ 想恢复的人找不到按钮）", () => {
    const html = render();
    const tag = buttonTag(html, "恢复默认");
    expect(tag).toContain("disabled");
    expect(tag).toContain("当前就在用内置");
  });

  it("0 份覆盖时不渲染「全部恢复内置」（死按钮）", () => {
    expect(render()).not.toContain("全部恢复内置");
  });

  it("状态行同时给内置与当前字数", () => {
    const html = render({ overrides: { prompts: { novel: "短" } } });
    // antd / SSR 会插 `<!-- -->`（已归一），这里只断两段文案与各自的数字
    expect(html).toContain("内置 21 字");
    expect(html).toContain("当前 1 字");
  });

  it("有覆盖：展示覆盖文本 + 「编辑 / 恢复默认 / 与内置对比」，徽标为「自定义」", () => {
    const html = render({ overrides: { prompts: { novel: "我的自定义 OVERRIDE_TEXT" } } });
    expect(html).toContain("OVERRIDE_TEXT");
    expect(html).not.toContain("NOVEL_BUILTIN");
    expect(html).toContain("自定义");
    expect(buttonTag(html, "编辑")).toBeTruthy();
    expect(buttonTag(html, "恢复默认")).toBeTruthy();
    expect(buttonTag(html, "与内置对比")).toBeTruthy();
    // 原「查看内置原文」弹窗已删除（- 行即内置原文）
    expect(html).not.toContain("查看内置原文");
  });

  it("展开对比：行内块给 `+N / -M` 与逐行差异，未变段默认折叠", () => {
    const builtin = "一\n二\n三\n四\n五";
    const custom = "一\n二改\n三\n四\n五";
    const html = render({
      diffOpen: true,
      overrides: { builtin: { ...BUILTIN, novel: builtin }, prompts: { novel: custom } },
    });
    expect(html).toContain("与内置原文的差异");
    expect(html).toContain("+1 · -1");
    expect(html).toContain("二改");
    expect(html).toContain("复制内置原文");
  });

  it("开关关闭：徽标变「已停用」，仍展示覆盖文本（可再打开）", () => {
    const html = render({ overrides: { enabled: false, prompts: { novel: "保留文本" } } });
    expect(html).toContain("已停用");
    expect(html).toContain("保留文本");
  });

  it("有未保存改动时两个恢复按钮都禁用（含只改了 `enabled` 开关的脏态）", () => {
    const html = render({ overrides: { prompts: { novel: "旧的" } }, restoreDisabled: true });
    expect(buttonTag(html, "恢复默认")).toContain("disabled");
    expect(buttonTag(html, "全部恢复内置")).toContain("disabled");
  });
});

describe("PromptOverrideView · 编辑态与校验", () => {
  it("编辑态：可写、显示「取消」，不再出现「自定义 / 编辑 / 恢复默认」", () => {
    const html = render({ draft: { editing: true, text: "过滤掉旧值" }, dirty: true });
    expect(textareaTag(html)).not.toMatch(/readOnly/i);
    expect(html).toContain("过滤掉旧值");
    expect(html).toMatch(/取\s*消/); // antd 两字按钮插空格：`取 消`
    expect(html).toContain("保存后下一轮对话生效");
    // 编辑态：不出现视图切换 / 对比 / 恢复（它们都是只读态的事）
    expect(html).not.toContain("与内置对比");
    expect(html).not.toContain("恢复默认");
    expect(html).not.toContain("原文");
  });

  it("保存按钮：脏才可点（未改动 / 保存中均禁用）", () => {
    expect(buttonTag(render({ dirty: false }), "保存")).toContain("disabled");
    expect(buttonTag(render({ dirty: true }), "保存")).not.toContain("disabled");
    // antd 的 loading 不会给按钮加 disabled 属性（运行时截点击），只加 `ant-btn-loading` 类
    expect(buttonTag(render({ dirty: true, saving: true }), "保存")).toContain("ant-btn-loading");
  });

  it("服务端校验失败：就地展示文案，不清空输入", () => {
    const html = render({
      draft: { editing: true, text: "超长内容" },
      dirty: true,
      saveError: "提示词「novel」超过 8000 字符上限",
    });
    expect(html).toContain("超过 8000 字符上限");
    expect(html).toContain("超长内容");
  });

  it("覆盖文件损坏：顶部错误条说明「已整份忽略」并带可读原因", () => {
    const html = render({
      overrides: { fileStatus: "invalid", error: "不是合法 JSON" },
    });
    expect(html).toContain("覆盖文件已整份忽略");
    expect(html).toContain("不是合法 JSON");
  });
});

describe("sourceLabel（来源徽标单源）", () => {
  it("旧本机配置有可导入内容才渲染「导入本机旧配置」入口", () => {
    expect(render()).not.toContain("导入本机旧配置");
    expect(render({ legacyAvailable: true })).toContain("导入本机旧配置");
  });

  it("键集由服务端下发：练习书只渲染「练习」一份（小说/推演/补全不出现）", () => {
    const html = render({ overrides: { keys: ["practice"] }, active: "practice" });
    expect(html).toContain("练习");
    expect(html).not.toContain("剧情推演");
    expect(html).not.toContain("行内补全");
  });

  it("零覆盖时开关禁用（没有可停用的内容），文案是「启用本书自定义提示词」", () => {
    const html = render();
    expect(html).toContain("启用本书自定义提示词");
    expect(html).toContain("ant-switch-disabled");
  });

  it("无覆盖一律「内置」；有覆盖按开关分「自定义 / 已停用」", () => {
    expect(sourceLabel(undefined, true)).toBe("内置");
    expect(sourceLabel(undefined, false)).toBe("内置"); // 没覆盖时开关无意义，不谎报「已停用」
    expect(sourceLabel("自定义文本", true)).toBe("自定义");
    expect(sourceLabel("自定义文本", false)).toBe("已停用");
  });
});
