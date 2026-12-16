import { renderToString } from "react-dom/server";
import { describe, expect, it, afterEach } from "vitest";
import { ShortcutsSection } from "./shortcuts-section";
import { PiDirPanel } from "./pi-dir-panel";
import type { ZoomState } from "../../lib/desktop";
import { ZoomControl } from "./zoom-panel";
import { projectConfigFixture } from "../../test-fixtures";
import { CloudBackupPanel } from "./cloud-backup-panel";
import { useCloudStore } from "../../stores/cloud";
import { useProjectStore } from "../../stores/project";
import { emptyProviderForm, type CustomProviderForm } from "../../lib/models-config";
import { ModelsProvidersCard, type ModelsProvidersState } from "./models-providers-panel";

describe("ShortcutsSection", () => {
  it("渲染区块标题、说明行与 Ctrl + S 行（含说明文案）", () => {
    const html = renderToString(<ShortcutsSection />);
    expect(html).toContain("快捷键");
    expect(html).toContain("以下快捷键在应用内任意页面生效");
    expect(html).toContain("Ctrl + S");
    expect(html).toContain("保存当前内容");
  });

  it("列出整栏快捷键两行（左栏 Ctrl + B、右栏 Ctrl + Shift + B）", () => {
    const html = renderToString(<ShortcutsSection />);
    expect(html).toContain("Ctrl + B");
    expect(html).toContain("Ctrl + Shift + B");
    expect(html).toContain("收起 / 展开左栏（桌面态）");
    expect(html).toContain("收起 / 展开右栏（桌面态）");
  });
});

describe("pi-dir-panel（隔离作用域）", () => {
function setWindow(value: unknown): void {
  (globalThis as unknown as { window?: unknown }).window = value;
}

afterEach(() => {
  delete (globalThis as unknown as { window?: unknown }).window;
});

describe("PiDirPanel · 浏览按钮", () => {
  it("浏览器形态（无桥）→ 整钮不渲染", () => {
    expect(renderToString(<PiDirPanel />)).not.toContain("浏览…");
  });

  it("桌面形态（有桥）→ 渲染「浏览…」", () => {
    setWindow({
      aiEditorDesktop: {
        pickDirectory: async () => null,
        getLibraryRoot: async () => null,
        changeLibraryRoot: async () => null,
        onFlushRequest: () => () => {},
      },
    });
    expect(renderToString(<PiDirPanel />)).toContain("浏览…");
  });
});
});

function renderZoom(state: ZoomState | null): string {
  return renderToString(<ZoomControl state={state} onStep={() => {}} />).replace(/<!--[^>]*-->/g, "");
}

function buttonTag(html: string, label: string): string {
  const match = new RegExp(`<button[^>]*aria-label="${label}"[^>]*>`).exec(html);
  expect(match).not.toBeNull();
  return match?.[0] ?? "";
}

const MID: ZoomState = { percent: 125, atMin: false, atMax: false, atDefault: false };

describe("ZoomControl · 读取态", () => {
  it("未读到状态时三个按钮全禁用，文案是「读取中…」", () => {
    const html = renderZoom(null);
    expect(html).toContain("读取中…");
    for (const label of ["缩小界面", "放大界面", "恢复 100%"]) expect(buttonTag(html, label)).toContain("disabled");
  });
});

describe("ZoomControl · 中间档", () => {
  it("显示当前百分比，三个按钮都可用", () => {
    const html = renderZoom(MID);
    expect(html).toContain("125%");
    expect(html).toContain('aria-live="polite"');
    for (const label of ["缩小界面", "放大界面", "恢复 100%"]) expect(buttonTag(html, label)).not.toContain("disabled");
  });
});

describe("ZoomControl · 端点", () => {
  it("最小档只禁用「缩小」", () => {
    const html = renderZoom({ ...MID, percent: 80, atMin: true });
    expect(buttonTag(html, "缩小界面")).toContain("disabled");
    expect(buttonTag(html, "放大界面")).not.toContain("disabled");
  });

  it("最大档只禁用「放大」", () => {
    const html = renderZoom({ ...MID, percent: 200, atMax: true });
    expect(buttonTag(html, "放大界面")).toContain("disabled");
    expect(buttonTag(html, "缩小界面")).not.toContain("disabled");
  });

  it("已在 100% 时「恢复 100%」禁用（atDefault 由主进程给，不在前端比对 100）", () => {
    const html = renderZoom({ percent: 100, atMin: false, atMax: false, atDefault: true });
    expect(html).toContain("100%");
    expect(buttonTag(html, "恢复 100%")).toContain("disabled");
  });
});

describe("cloud-backup-panel（隔离作用域）", () => {
const HINT = "当前自动备份频率为「关闭」→ 自动推送不会触发（至少选一个备份频率）";

function render(autoPush: boolean, backupFrequencyMinutes: number | null): string {
  Object.assign(useCloudStore.getInitialState(), {
    status: {
      configured: true,
      url: "https://dav.example.com/dav",
      username: "u",
      device: "本机",
      deviceConfigured: false,
      autoPush,
      projectId: "proj-1",
      remote: null,
      local: null,
      state: "unconfigured" as const,
    },
  });
  Object.assign(useProjectStore.getInitialState(), {
    config: projectConfigFixture({ name: "青云记", backupFrequencyMinutes }),
  });
  return renderToString(<CloudBackupPanel />);
}

afterEach(() => {
  Object.assign(useCloudStore.getInitialState(), { status: null });
  Object.assign(useProjectStore.getInitialState(), { config: null });
});

describe("CloudBackupPanel · 自动推送条件提示", () => {
  it("自动推送开 + 备份频率为「关闭」→ 显示提示行（说明行同时写明随频率触发）", () => {
    const html = render(true, null);

    expect(html).toContain(HINT);
    expect(html).toContain("随自动备份频率触发：创作数据（正文、参考资料、大纲、项目设置、项目规则、本书提示词）有变更");
    expect(html).toContain("备份频率关闭时不会自动推送");
    expect(html).toContain("聊天记录不进包、不会上云");
    expect(html).not.toContain("纯聊天不单独触发");
  });

  it("备份频率已选 → 不显示提示行", () => {
    expect(render(true, 10)).not.toContain(HINT);
  });

  it("自动推送关 → 不显示提示行（频率关闭也不提示：没有在等它干活）", () => {
    expect(render(false, null)).not.toContain(HINT);
  });
});
});

function renderProviders(state: ModelsProvidersState, providers: CustomProviderForm[] = []): string {
  return renderToString(
    <ModelsProvidersCard
      state={state}
      providers={providers}
      onAdd={() => {}}
      onEdit={() => {}}
      onDelete={() => {}}
      onReload={() => {}}
    />,
  ).replace(/<!--[^>]*-->/g, "");
}

function addButtonTag(html: string): string {
  const index = html.search(/添\s*加/);
  expect(index).toBeGreaterThan(-1);
  return html.slice(0, index).split("<button").pop() ?? "";
}

const READY: ModelsProvidersState = { status: "ready" };

const PROVIDERS: CustomProviderForm[] = [
  {
    ...emptyProviderForm(),
    id: "my-gateway",
    name: "我的网关",
    baseUrl: "https://api.example.com/v1",
    models: [
      { id: "m1", name: "", contextWindow: "", maxTokens: "", reasoning: false, extra: {} },
      { id: "m2", name: "", contextWindow: "", maxTokens: "", reasoning: false, extra: {} },
    ],
  },
];

describe("ModelsProvidersCard · 列表与读取态", () => {
  it("加载中：读取中文案 + 「添加」禁用（编辑无目标可点）", () => {
    const html = renderProviders({ status: "loading" });

    expect(html).toContain("读取中…");
    expect(addButtonTag(html)).toContain('disabled=""');
    expect(html).toContain('aria-label="重新读取"');
  });

  it("空列表：empty-state 文案 + 「添加」可点", () => {
    const html = renderProviders(READY);

    expect(html).toContain("还没有自定义模型服务");
    expect(addButtonTag(html)).not.toContain("disabled");
    expect(html).not.toContain('aria-label="编辑');
  });

  it("有 provider：名称 + provider id（font-mono）+ N 个模型 + 编辑 / 删除按钮", () => {
    const html = renderProviders(READY, PROVIDERS);

    expect(html).toContain("我的网关");
    expect(html).toContain("my-gateway");
    expect(html).toContain("font-mono");
    expect(html).toContain("2 个模型");
    expect(html).toContain('aria-label="编辑 my-gateway"');
    expect(html).toContain('aria-label="删除 my-gateway"');
    expect(html).not.toContain("还没有自定义模型服务");
  });

  it("没填名称时用 provider id 当行标题", () => {
    const html = renderProviders(READY, [{ ...emptyProviderForm(), id: "my-gateway" }]);

    expect(html).toContain(">my-gateway</span>");
    expect(html).toContain("0 个模型");
  });

  it("读取失败：行内原因 + 「添加」禁用（重新读取仍在标题行）", () => {
    const html = renderProviders({ status: "load-failed", reason: "无法连接服务" });

    expect(html).toContain("读取 models.json 失败：无法连接服务");
    expect(addButtonTag(html)).toContain('disabled=""');
    expect(html).toContain('aria-label="重新读取"');
  });

  it("解析失败：禁用编辑并指路下方 JSON 编辑器", () => {
    const html = renderProviders({ status: "parse-failed", reason: "不是合法 JSON（Unexpected token）" });

    expect(html).toContain("models.json 无法读取：不是合法 JSON");
    expect(html).toContain("本机配置文件 → 自定义模型");
    expect(addButtonTag(html)).toContain('disabled=""');
    expect(html).toContain('aria-label="重新读取"');
  });

  it("说明行写明两个入口写同一份文件与注释口径", () => {
    const html = renderProviders(READY, PROVIDERS);

    expect(html).toContain("先保存 JSON 再回来用表单");
    expect(html).toContain("models.json.bak");
  });
});
