import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC = fileURLToPath(new URL("..", import.meta.url));

function code(rel: string): string {
  return readFileSync(join(SRC, rel), "utf8")
    .split("\n")
    .filter((line) => !/^\s*(\/\/|\/\*|\*)/.test(line))
    .join("\n");
}

const detail = code("pages/EntityDetail.tsx");
const workbench = code("pages/SettingWorkbench.tsx");

describe("设定详情引用 chip 的离开守卫（源码扫描）", () => {
  it("父 / 子两处 chip 都走 openSettingWithGuard（to + onClick 共存）", () => {
    expect(detail.match(/openSettingWithGuard\(/g) ?? []).toHaveLength(3);
    expect(detail.match(/to=\{`\/setting\//g) ?? []).toHaveLength(2);
    expect(detail).toContain("if (!isPlainLeftClick(event)) return;");
    expect(detail).toContain("void confirmLeave().then");
  });

  it("窄屏「设定树」返回条在修饰键 / 中键时早退", () => {
    expect(workbench).toContain("if (!isPlainLeftClick(e)) return;");
  });
});

const practice = readFileSync(new URL("./PracticeDetail.tsx", import.meta.url), "utf8");
const free = readFileSync(new URL("./FreeDetail.tsx", import.meta.url), "utf8");
const shared = readFileSync(new URL("./practice-detail-shared.tsx", import.meta.url), "utf8");

const PAGES = [
  { name: "PracticeDetail", source: practice },
  { name: "FreeDetail", source: free },
] as const;

describe("共用容器的草稿守卫（两条详情页共用）", () => {
  it("注册全站离开守卫，dirty 覆盖 pending 与 saving；hook 在早退之前（hooks 顺序不得依赖首帧数据）", () => {
    expect(shared).toContain('const unsaved = saveState === "pending" || saveState === "saving";');
    expect(shared).toContain("useUnsavedGuard(unsaved, confirmDiscardDraft);");
    expect(shared).toContain('from "../hooks/use-unsaved-guard"');
    const hook = shared.indexOf("useUnsavedGuard(unsaved, confirmDiscardDraft);");
    const early = shared.indexOf("if (missing) return");
    expect(hook).toBeGreaterThan(-1);
    expect(early).toBeGreaterThan(-1);
    expect(hook).toBeLessThan(early);
  });
});

describe.each(PAGES)("$name 的草稿守卫（页面差异）", ({ source }) => {
  it("放弃确认走全局 confirm（不新造弹窗），文案说明后果", () => {
    expect(shared).toContain("useUiStore.getState().confirm({");
    expect(source).toContain("离开后将丢失");
  });
});

describe("详情保存按钮的脏门禁（源码扫描）", () => {
  it("EntityDetail 两套页头都按 dirty 门禁", () => {
    const source = code("pages/EntityDetail.tsx");
    expect(source.match(/disabled=\{!detail \|\| !dirty \|\| saving\}/g) ?? []).toHaveLength(2);
  });

  it("OutlineDetail / TimelineDetail / HookPanel / 人物详情都按 dirty 门禁", () => {
    expect(code("pages/OutlineDetail.tsx")).toContain("disabled={!dirty || saving}");
    expect(code("pages/TimelineDetail.tsx")).toContain("disabled={!detail || !dirty || saving}");
    const hook = code("pages/HookPanel.tsx");
    expect(hook).toContain("const editDirty =");
    expect(hook).toContain("disabled={editSaving || !editDirty}");
    expect(code("components/character/character-detail.tsx")).toContain(
      "disabled={saving || !dirty}",
    );
  });

  it("参考资料工具条保存不在门禁范围（点击恒发一次 PUT）", () => {
    expect(code("pages/ReferenceDetail.tsx")).not.toContain("disabled={!metadataDirty");
  });
});

describe("参考资料元信息的判脏与守卫（源码扫描）", () => {
  it("状态行读 metadataDirty，且元信息脏时注册离开守卫", () => {
    const source = code("pages/ReferenceDetail.tsx");
    expect(source).toContain("referenceMetadataDirty(detail, form)");
    expect(source).toContain("useUnsavedGuard(metadataDirty");
    expect(source).toContain("state={displayedSaveState}");
  });
});

const readingPage = readFileSync(new URL("./Reading.tsx", import.meta.url), "utf8");
const css = readFileSync(
  new URL("../components/blocknote/blocknote.css", import.meta.url),
  "utf8",
);

function readingSurfaceRule(): string {
  const start = css.indexOf(".reading-surface {\n  background-color");
  expect(start).toBeGreaterThan(-1);
  const end = css.indexOf("}", start);
  expect(end).toBeGreaterThan(start);
  return css.slice(start, end);
}

describe("阅读页排版：CSS 变量在阅读容器上真正有消费者", () => {
  it("`.reading-surface` 消费字体 / 字号 / 行高 / 纸张四个变量（只差 fallback 不算）", () => {
    const rule = readingSurfaceRule();
    for (const variable of [
      "--writing-font",
      "--writing-font-size",
      "--writing-line-height",
      "--paper-bg",
    ]) {
      expect(rule, `缺少消费者：${variable}`).toContain(variable);
    }
  });

  it("纹理两档（ruled / grid）都覆盖阅读容器，并与写作面共用纹理间距常量（只声明一次）", () => {
    expect(css).toContain('.reading-surface[data-writing-paper="ruled"]');
    expect(css).toContain('.reading-surface[data-writing-paper="grid"]');
    expect(css.match(/--writing-paper-step:\s*28px/g)?.length).toBe(1);
  });

  it("阅读容器不套段首缩进（阅读列用段间距，不应用 data-writing-indent）", () => {
    expect(css).not.toContain(".reading-surface[data-writing-indent");
  });
});

describe("阅读页排版：页面把偏好挂到容器上", () => {
  it("取同一份写作面偏好，并挂 `toWritingCssVars` + `data-writing-paper`", () => {
    expect(readingPage).toContain("useWritingPrefs()");
    expect(readingPage).toContain("toWritingCssVars(writingPrefs)");
    expect(readingPage).toContain("data-writing-paper={writingPrefs.paperTexture}");
    expect(readingPage).toContain("reading-surface");
    expect(readingPage).not.toContain("data-writing-indent");
  });
});

const PAGE = "pages/Outline.tsx";
const CONTROL = "components/outline/outline-filter-control.tsx";



const page = code(PAGE);
const control = code(CONTROL);

function functionBody(source: string, signature: string): string {
  const start = source.indexOf(signature);
  expect(start).toBeGreaterThan(-1);
  return source.slice(start, source.indexOf("\n  }", start));
}

describe("大纲树筛选接线（源码扫描）", () => {
  it("渲染的是筛选后的树：filterOutlineNodes → renderNodes（判定不吃渲染用的副本以外的东西）", () => {
    expect(page).toContain("filterOutlineNodes(outline?.children ?? [], filter)");
    expect(page).toContain("renderNodes(visibleNodes, 0)");
  });

  it("② 编号恒按全树：numberOutline 只吃 outline，从不吃筛选结果", () => {
    expect(page).toContain("numberOutline(outline).labels");
    expect(page.match(/numberOutline\(/g) ?? []).toHaveLength(1);
  });

  it("③ 筛选态不能拖拽：行 draggable 置 false + 拖拽唯一入口 handleDragStart 早退", () => {
    const draggable = page.split("\n").filter((line) => line.includes("draggable:"));
    expect(draggable).toHaveLength(1);
    expect(draggable[0]).toContain("!filterActive");
    const body = functionBody(page, "function handleDragStart");
    expect(body).toContain("if (filterActive) return;");
    expect(body).toContain("setDragNodeId(node.id)");
    expect(functionBody(page, "function handleRootDragOver")).toContain("if (!dragNode");
  });

  it("④ 不持久化：筛选是组件态——页面与控件都不碰 localStorage，筛选相关行不碰 URL", () => {
    for (const [name, source] of [
      [PAGE, page],
      [CONTROL, control],
    ] as const) {
      expect(source, name).not.toContain("localStorage");
      const lines = source.split("\n").filter((line) => /filter/i.test(line));
      expect(lines.length, name).toBeGreaterThan(0);
      for (const line of lines) expect(line, name).not.toMatch(/location|navigate|hash/);
    }
  });
});
describe("筛选态强制展开（命中章不能藏在收起卷里）", () => {
  it("渲染用的折叠判定必须与 filterActive 相与（否则收起卷里的命中章不显示）", () => {
    expect(page).toContain("const isCollapsed = !filterActive && collapsed.has(node.id);");
  });

  it("筛选态不渲染折叠箭头（整树强制展开，箭头点了没反应 ⇒ 换同几何占位）", () => {
    expect(page).toContain("hasChildren && filterActive");
  });
});

const HOOK_PANEL = "pages/HookPanel.tsx";



const hookPage = code(HOOK_PANEL);

function effectOf(source: string, call: string): string {
  const start = source.indexOf(call);
  expect(start).toBeGreaterThan(-1);
  const deps = source.indexOf("}, [", start);
  expect(deps).toBeGreaterThan(-1);
  return source.slice(start, source.indexOf("\n", deps));
}

describe("伏笔页「已写未回收」失败态接线（源码扫描）", () => {
  it("① 失败不清空数据：唯一的数据写入在成功分支（`res.items`），catch 只置失败标记", () => {
    expect(hookPage).not.toMatch(/\.catch\(\(\) => setWrittenUnresolved\(/);
    expect(hookPage.match(/setWrittenUnresolved\(\[\]\)/g) ?? []).toHaveLength(0);

    const block = effectOf(hookPage, "getWrittenUnresolvedHooks()");
    expect(block.match(/setWrittenUnresolved\(/g) ?? []).toHaveLength(1);
    expect(block).toContain("setWrittenUnresolved(res.items)");
    expect(block).toContain("setWrittenUnresolvedFailed(true)");
    expect(block.match(/setWrittenUnresolvedFailed\(false\)/g) ?? []).toHaveLength(1);
  });

  it("② 三态判定走纯函数：页面引用 hookPanelWrittenState(，不自拼 error/empty 三元", () => {
    expect(hookPage).toContain("hookPanelWrittenState(");
    expect(hookPage.match(/writtenState === "error"/g) ?? []).toHaveLength(1);
    expect(hookPage.match(/writtenState === "empty"/g) ?? []).toHaveLength(1);
    expect(hookPage).not.toContain("visibleItems.length === 0");
  });

  it("③ 失败时不渲染「没有命中」：错误条只属于 error 分支，empty 提示只属于 empty 分支", () => {
    expect(hookPage).toContain('message="已写未回收检测失败"');
    const errorAt = hookPage.indexOf("writtenState === \"error\"");
    const emptyAt = hookPage.indexOf("writtenState === \"empty\"");
    expect(errorAt).toBeGreaterThan(-1);
    expect(emptyAt).toBeGreaterThan(errorAt);
    expect(hookPage.indexOf("的伏笔。</span>")).toBeGreaterThan(emptyAt);
  });

  it("③ 重试只重拉本端点：错误条 onRetry 走 writtenRetryTick，不动 reloadTick", () => {
    expect(hookPage).toContain("onRetry={() => setWrittenRetryTick((t) => t + 1)}");
    expect(effectOf(hookPage, "getWrittenUnresolvedHooks()")).toContain(
      "}, [reloadTick, writtenRetryTick]);",
    );
    expect(effectOf(hookPage, 'listEntities("hook"')).toContain("}, [reloadTick]);");
  });
});

describe("伏笔编辑弹窗的未保存确认（源码扫描）", () => {
  it("① 三条关闭路径共用一个关闭函数（Esc / 遮罩 / 取消）", () => {
    expect(hookPage).toContain("async function requestCloseEdit(");
    expect(hookPage).toContain("if (!v) void requestCloseEdit();");
    expect(hookPage).toContain("onClick={() => void requestCloseEdit()}");
    expect(hookPage).not.toContain("!v && !editSaving && setEditTarget(null)");
    expect(hookPage).not.toContain('<Button onClick={() => setEditTarget(null)} disabled={editSaving}>');
  });

  it("② 在途早退 + 脏时 confirm（不静默丢草稿）", () => {
    const start = hookPage.indexOf("async function requestCloseEdit(");
    expect(start).toBeGreaterThan(-1);
    const body = hookPage.slice(start, hookPage.indexOf("useSaveShortcut(", start));
    expect(body).toContain("if (editSaving) return;");
    expect(body).toContain("if (editDirty) {");
    expect(body).toContain("await useUiStore.getState().confirm(");
    expect(body).toContain("if (!ok) return;");
    expect(body).toContain("setEditTarget(null);");
  });

  it("③ 脏判定复用保存侧 diffData（页面不另算一套）", () => {
    expect(hookPage).toContain("diffData(editTarget.data, editForm) !== null");
  });
});

const restoreDashboard = readFileSync(new URL("./Dashboard.tsx", import.meta.url), "utf8");
const navRail = readFileSync(new URL("../components/nav/NavRail.tsx", import.meta.url), "utf8");

describe("书架「从云端恢复」入口", () => {
  it("「导入备份」旁并列一个「从云端恢复…」按钮（同一页头 action 行内）", () => {
    expect(restoreDashboard).toContain("导入备份");
    expect(restoreDashboard).toMatch(/从云端恢复…\s*<\/Button>/);
    expect(restoreDashboard).toMatch(/导入备份\s*<\/Button>[\s\S]{0,400}?从云端恢复…/);
  });

  it("点击只开受控对话框（不新增一级导航）", () => {
    expect(restoreDashboard).toMatch(/onClick=\{\(\) => setCloudRestoreOpen\(true\)\}/);
    expect(navRail).not.toContain("从云端恢复");
    expect(navRail).not.toContain("云端恢复");
  });

  it("对话框挂在书架页（受控：open = cloudRestoreOpen）", () => {
    expect(restoreDashboard).toContain("<CloudRemoteBooksDialog");
    expect(restoreDashboard).toMatch(/<CloudRemoteBooksDialog[\s\S]{0,120}?open=\{cloudRestoreOpen\}/);
  });

  it("导入成功只刷新书架（不自动打开新书：无跳转、无 openProjectAt）", () => {
    expect(restoreDashboard).toMatch(/onImported=\{\(\) => void loadBookshelf\(\)\}/);
    expect(restoreDashboard).not.toMatch(/<CloudRemoteBooksDialog[\s\S]{0,200}?navigate\(/);
  });
});

const dashboard = readFileSync(new URL("./Dashboard.tsx", import.meta.url), "utf8");

describe("书架行渲染", () => {
  it("小说分区直接渲染该书分区的行（分组只看 kind，不再有二级小标题）", () => {
    expect(dashboard).toContain("partitions.novel.map((book)");
    expect(dashboard).not.toContain("groupShelfBooks");
  });

  it("当前书判定走纯函数 isCurrentBook（按项目 id，不再按书名）", () => {
    expect(dashboard).toContain("isCurrentBook(book, config)");
    expect(dashboard).not.toMatch(/book\.name\s*===\s*config\??\.name/);
  });

  it("打开语义仍挂在 isCurrent 上（判定只服务识别，不改变打开行为）", () => {
    expect(dashboard).toMatch(/if \(isCurrent\) navigate\(WORKSPACE_ENTRY_PATH\[book\.kind\]\)/);
  });
});

describe("书架行结构", () => {
  it("行容器是 div（不再是整行 button），内层「打开」按钮与行尾垃圾桶并列", () => {
    expect(dashboard).toMatch(/<li key=\{book\.path\}>\s*<div/);
    expect(dashboard).toMatch(/title=\{[\s\S]{0,120}?打开《\$\{book\.name\}》/);
    expect(dashboard).toContain('aria-label="删除书籍"');
    expect(dashboard).toContain('title="删除书籍"');
    expect(dashboard).toContain("<DeleteOutlined");
  });

  it("旧形态不得回归：整行 button（`flex w-full … py-2.5` 行类）不再出现在 <button 上", () => {
    expect(dashboard).not.toMatch(/<button\b[\s\S]{0,240}?"flex w-full items-center gap-3 px-3 py-2\.5/);
  });

  it("删书确认框挂在书架页（受控：book = deleteTarget；两者共用同一实例）", () => {
    expect(dashboard).toContain("<BookDeleteDialog");
    expect(dashboard).toMatch(/<BookDeleteDialog[\s\S]{0,120}?book=\{deleteTarget\}/);
  });

  it("当前书条并列「删除」入口（导出 / 重命名那一行）", () => {
    expect(dashboard).toMatch(/重命名\s*<\/Button>[\s\S]{0,600}?删除/);
  });
});

describe("读不出的工作区提示", () => {
  it("根首页读 bookshelf.unreadable，提示渲染在两分区之上", () => {
    expect(dashboard).toContain("bookshelf?.unreadable ?? []");
    expect(dashboard).toContain("<UnreadableShelfBanner");
    expect(dashboard).toContain("onRetry={() => void loadBookshelf()}");
  });

  it("书架加载失败面走 error-banner（不再手写灰卡 + 裸 p）", () => {
    expect(dashboard).toContain("<ErrorBanner");
    expect(dashboard).not.toContain("rounded-md border border-border bg-card p-3");
  });
});

describe("当前书条导出入口", () => {
  it("「导出」按钮开弹窗（不再直接发起下载）", () => {
    expect(dashboard).toMatch(/导出\s*<\/Button>/);
    expect(dashboard).toMatch(/onClick=\{\(\) => setExportOpen\(true\)\}/);
    expect(dashboard).toContain("<ExportBookDialog");
  });

  it("弹窗只上报所选类型 / 排版 / 章区间（onExport(kind, layout, range)），不自己下载", () => {
    expect(dashboard).toMatch(
      /<ExportBookDialog[\s\S]{0,520}?onExport=\{\(kind, layout, range\) => void handleExportBook\(/,
    );
  });

  it("弹窗拿到当前工作区 kind（练习工作区只给三文件包一项）", () => {
    expect(dashboard).toMatch(/<ExportBookDialog[\s\S]{0,360}?workspaceKind=\{config\?\.kind \?\? "novel"\}/);
  });

  it("handleExportBook 按 kind 分派五个端点（纯文本带 layout 参数），成功关框、失败留框", () => {
    expect(dashboard).toMatch(
      /kind === "novel"\s*\? await exportNovelZip\(range\)\s*:\s*kind === "txt"\s*\? await exportNovelTxt\(layout, range\)\s*:\s*kind === "epub"\s*\? await exportNovelEpubZip\(range\)\s*:\s*kind === "docx"\s*\? await exportNovelDocx\(range\)\s*:\s*await exportProjectZip\(\)/,
    );
    expect(dashboard).toMatch(
      /async function handleExportBook\(\s*name: string,\s*kind: ExportBookKind,\s*layout: NovelTxtLayout,\s*range: \{ fromChapterId\?: string; toChapterId\?: string \} = \{\},\s*\)/,
    );
    expect(dashboard).toContain("setExportOpen(false)");
  });
});
