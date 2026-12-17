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

type Scope = "all" | "save" | "reload";
type Fragments = Partial<Record<Scope, readonly string[]>>;
type Phase = readonly [title: string, checks: Fragments, missing?: Fragments];

function expectChecks(sources: Record<Scope, string>, checks: Fragments, missing: Fragments = {}): void {
  for (const [scope, fragments] of Object.entries(checks)) {
    for (const fragment of fragments) expect(sources[scope as Scope], fragment).toContain(fragment);
  }
  for (const [scope, fragments] of Object.entries(missing)) {
    for (const fragment of fragments) expect(sources[scope as Scope], fragment).not.toContain(fragment);
  }
}

const WIRING_CASES = [
  {
    name: "自定义模型表单的旧快照守卫（源码扫描）",
    rel: MODELS,
    saveMarkers: ["async function commit(", "function openNew("],
    reloadMarkers: ["async function requestReload(", "async function handleSave("],
    phases: [
      ["① 保存前再读当前原文并比对（比对单源 = lib/config-file）", { save: ['getConfigFile("models.json")', "configFileChanged(loadedText, current)"], all: ['from "../../lib/config-file"'] }],
      ["② 不一致中止并给指路文案（不静默回写）", { save: ['return { status: "failed", error: CONFIG_STALE_MESSAGE };'] }],
      ["③ 保存成功后把写出的文本回写成快照", { save: ["const text = composeModelsText(original, next);", 'await saveConfigFile("models.json", text);', "setLoadedText(text);"] }],
      ["④ 重新读取在弹窗有改动时先确认", { reload: ["if (draft !== null)", "await useUiStore.getState().confirm("], all: ["onReload={() => void requestReload()}"] }, { all: ["onReload={() => setAttempt("] }],
    ] as Phase[],
  },
  {
    name: "运行参数表单的旧快照守卫（源码扫描）",
    rel: RUNTIME,
    saveMarkers: ["async function handleSave(", "return ("],
    reloadMarkers: ["async function requestReload(", "return ("],
    phases: [
      ["① 保存前再读当前原文并比对（快照存在 ready 态的 text 里）", { save: ['getConfigFile("settings.json")', "configFileChanged(state.text, current)"], all: ["original: Record<string, unknown>; text: string }", "text: res.content"] }],
      ["② 不一致中止并给指路文案（不静默回写）", { save: ["setSaveError(CONFIG_STALE_MESSAGE);"] }],
      ["③ 保存成功后把写出的文本回写成快照", { save: ["const text = composeSettingsText(state.original, next);", 'await saveConfigFile("settings.json", text);', "params: next, original: state.original, text"] }],
      ["④ 重新读取在表单 dirty 时先确认", { reload: ["if (runtimeParamsDirty(state, draft))", "await useUiStore.getState().confirm("], all: ["onReload={() => void requestReload()}"] }, { all: ["onReload={() => setAttempt("] }],
    ] as Phase[],
  },
  {
    name: "联网搜索表单的旧快照守卫（源码扫描）",
    rel: SEARCH_KEY,
    saveMarkers: ["async function handleSave(", "async function requestReload("],
    reloadMarkers: ["async function requestReload(", "  return ("],
    phases: [
      ["① 快照是原始文件文本，保存前重读并逐字比对", { save: ['getConfigFile("search.json")', "configFileChanged(state.loadedText, current.content)"], all: ['from "../../lib/config-file"'] }],
      ["② 不一致中止并给指路文案（不静默回写）", { save: ["setSaveError(CONFIG_STALE_MESSAGE);"] }],
      ["③ 保存成功后把写出的文本回写成快照（loadedKey 与 loadedText 同时前移）", { save: ["const text = composeSearchConfigText(draft);", 'await saveConfigFile("search.json", text);', "loadedKey: saved, loadedText: text"] }],
      ["④ 重新读取在表单 dirty 时先确认，且不走裸 setAttempt", { reload: ["if (searchKeyDirty(state, draft))", "await useUiStore.getState().confirm("], all: ["onReload={() => void requestReload()}"] }, { all: ["onReload={() => setAttempt(", "canReload"] }],
    ] as Phase[],
  },
  {
    name: "本机配置文件编辑器的旧快照守卫（源码扫描）",
    rel: CONFIG_EDITOR,
    saveMarkers: ["async function handleSave(", "async function requestReload("],
    reloadMarkers: ["async function requestReload(", "  return ("],
    phases: [
      ["① 保存前重读当前槽位并与 saved 逐字比对", { save: ["getConfigFile(active)", "configFileChanged(state.saved, current.content)"], all: ['from "../../lib/config-file"'] }],
      ["② 不一致中止并给指路文案（不静默回写）", { save: ["fileSaveFailed(prev, CONFIG_STALE_MESSAGE)"] }],
      ["③ 重新读取：dirty 时先确认，确认后用磁盘原文覆盖草稿", { reload: ["await useUiStore.getState().confirm(", "fileReloaded({ exists: res.exists, content: res.content })"], all: ["onClick={() => void requestReload()}"] }],
    ] as Phase[],
  },
];

for (const wiring of WIRING_CASES) {
  describe(wiring.name, () => {
    const all = code(wiring.rel);
    const save = section(all, wiring.saveMarkers[0], wiring.saveMarkers[1]);
    const reload = section(all, wiring.reloadMarkers[0], wiring.reloadMarkers[1]);
    const sources = { all, save, reload };
    for (const [title, checks, missing] of wiring.phases) {
      it(title, () => expectChecks(sources, checks, missing));
    }
  });
}

const DIR = fileURLToPath(new URL(".", import.meta.url));

const DRAFT_SOURCES = [
  "project-rules-section.tsx",
  "config-file-editor.tsx",
  "search-key-panel.tsx",
  "pi-dir-panel.tsx",
  "runtime-params-panel.tsx",
  "cloud-backup-panel.tsx",
  "llm-section.tsx",
];

describe("设置页离开守卫", () => {
  it("七处草稿源都调用 useRegisterDirty(", () => {
    const missing = DRAFT_SOURCES.filter(
      (file) => !readFileSync(DIR + file, "utf8").includes("useRegisterDirty("),
    );
    expect(missing).toEqual([]);
  });

  it("配置文件编辑器按**全部槽位**判脏（切到别的槽再离开也不能丢稿）", () => {
    const source = readFileSync(DIR + "config-file-editor.tsx", "utf8");
    expect(source).toContain("useRegisterDirty(Object.values(files).some(fileDirty))");
  });

  it("备份三级 sub-nav 切项先过 confirmLeave（点已选中项早退）", () => {
    const source = readFileSync(DIR + "backup-section.tsx", "utf8");
    expect(source).toContain("if (next === panel) return;");
    expect(source).toContain("void confirmLeave().then");
  });
});
