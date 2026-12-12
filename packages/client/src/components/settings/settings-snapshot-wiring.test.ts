import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC = fileURLToPath(new URL("../../", import.meta.url));

const MODELS = "components/settings/models-providers-panel.tsx";
const RUNTIME = "components/settings/runtime-params-panel.tsx";
const SEARCH_KEY = "components/settings/search-key-panel.tsx";
const CONFIG_EDITOR = "components/settings/config-file-editor.tsx";

function code(rel: string): string {
  return readFileSync(join(SRC, rel), "utf8")
    .split("\n")
    .filter((line) => !/^\s*(\/\/|\/\*|\*)/.test(line))
    .join("\n");
}

function section(source: string, startMarker: string, endMarker: string): string {
  const start = source.indexOf(startMarker);
  expect(start).toBeGreaterThan(-1);
  const end = source.indexOf(endMarker, start);
  expect(end).toBeGreaterThan(start);
  return source.slice(start, end);
}

describe("自定义模型表单的旧快照守卫（源码扫描）", () => {
  const models = code(MODELS);

  it("① 保存前再读当前原文并比对（比对单源 = lib/config-file）", () => {
    const commit = section(models, "async function commit(", "function openNew(");
    expect(commit).toContain('getConfigFile("models.json")');
    expect(commit).toContain("configFileChanged(loadedText, current)");
    expect(models).toContain('from "../../lib/config-file"');
  });

  it("② 不一致中止并给指路文案（不静默回写）", () => {
    const commit = section(models, "async function commit(", "function openNew(");
    expect(commit).toContain("return { status: \"failed\", error: CONFIG_STALE_MESSAGE };");
  });

  it("③ 保存成功后把写出的文本回写成快照", () => {
    const commit = section(models, "async function commit(", "function openNew(");
    expect(commit).toContain("const text = composeModelsText(original, next);");
    expect(commit).toContain('await saveConfigFile("models.json", text);');
    expect(commit).toContain("setLoadedText(text);");
  });

  it("④ 重新读取在弹窗有改动时先确认", () => {
    const reload = section(models, "async function requestReload(", "async function handleSave(");
    expect(reload).toContain("if (draft !== null)");
    expect(reload).toContain("await useUiStore.getState().confirm(");
    expect(models).toContain("onReload={() => void requestReload()}");
    expect(models).not.toContain("onReload={() => setAttempt(");
  });
});

describe("运行参数表单的旧快照守卫（源码扫描）", () => {
  const runtime = code(RUNTIME);

  it("① 保存前再读当前原文并比对（快照存在 ready 态的 text 里）", () => {
    const save = section(runtime, "async function handleSave(", "return (");
    expect(save).toContain('getConfigFile("settings.json")');
    expect(save).toContain("configFileChanged(state.text, current)");
    expect(runtime).toContain("original: Record<string, unknown>; text: string }");
    expect(runtime).toContain("text: res.content");
  });

  it("② 不一致中止并给指路文案（不静默回写）", () => {
    const save = section(runtime, "async function handleSave(", "return (");
    expect(save).toContain("setSaveError(CONFIG_STALE_MESSAGE);");
  });

  it("③ 保存成功后把写出的文本回写成快照", () => {
    const save = section(runtime, "async function handleSave(", "return (");
    expect(save).toContain("const text = composeSettingsText(state.original, next);");
    expect(save).toContain('await saveConfigFile("settings.json", text);');
    expect(save).toContain("params: next, original: state.original, text");
  });

  it("④ 重新读取在表单 dirty 时先确认", () => {
    const reload = section(runtime, "async function requestReload(", "return (");
    expect(reload).toContain("if (runtimeParamsDirty(state, draft))");
    expect(reload).toContain("await useUiStore.getState().confirm(");
    expect(runtime).toContain("onReload={() => void requestReload()}");
    expect(runtime).not.toContain("onReload={() => setAttempt(");
  });
});

describe("联网搜索表单的旧快照守卫（源码扫描）", () => {
  const search = code(SEARCH_KEY);

  it("① 快照是原始文件文本，保存前重读并逐字比对", () => {
    const save = section(search, "async function handleSave(", "async function requestReload(");
    expect(save).toContain('getConfigFile("search.json")');
    expect(save).toContain("configFileChanged(state.loadedText, current.content)");
    expect(search).toContain('from "../../lib/config-file"');
  });

  it("② 不一致中止并给指路文案（不静默回写）", () => {
    const save = section(search, "async function handleSave(", "async function requestReload(");
    expect(save).toContain("setSaveError(CONFIG_STALE_MESSAGE);");
  });

  it("③ 保存成功后把写出的文本回写成快照（loadedKey 与 loadedText 同时前移）", () => {
    const save = section(search, "async function handleSave(", "async function requestReload(");
    expect(save).toContain("const text = composeSearchConfigText(draft);");
    expect(save).toContain('await saveConfigFile("search.json", text);');
    expect(save).toContain("loadedKey: saved, loadedText: text");
  });

  it("④ 重新读取在表单 dirty 时先确认，且不走裸 setAttempt", () => {
    const reload = section(search, "async function requestReload(", "  return (");
    expect(reload).toContain("if (searchKeyDirty(state, draft))");
    expect(reload).toContain("await useUiStore.getState().confirm(");
    expect(search).toContain("onReload={() => void requestReload()}");
    expect(search).not.toContain("onReload={() => setAttempt(");
    expect(search).not.toContain("canReload");
  });
});

describe("本机配置文件编辑器的旧快照守卫（源码扫描）", () => {
  const editor = code(CONFIG_EDITOR);

  it("① 保存前重读当前槽位并与 saved 逐字比对", () => {
    const save = section(editor, "async function handleSave(", "async function requestReload(");
    expect(save).toContain("getConfigFile(active)");
    expect(save).toContain("configFileChanged(state.saved, current.content)");
    expect(editor).toContain('from "../../lib/config-file"');
  });

  it("② 不一致中止并给指路文案（不静默回写）", () => {
    const save = section(editor, "async function handleSave(", "async function requestReload(");
    expect(save).toContain("fileSaveFailed(prev, CONFIG_STALE_MESSAGE)");
  });

  it("③ 重新读取：dirty 时先确认，确认后用磁盘原文覆盖草稿", () => {
    const reload = section(editor, "async function requestReload(", "  return (");
    expect(reload).toContain("await useUiStore.getState().confirm(");
    expect(reload).toContain("fileReloaded({ exists: res.exists, content: res.content })");
    expect(editor).toContain("onClick={() => void requestReload()}");
  });
});
