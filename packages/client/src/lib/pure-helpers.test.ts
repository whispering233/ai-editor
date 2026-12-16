import { describe, expect, it } from "vitest";
import { novelRangeQuery } from "./api";
import { validateBookName } from "./book-name";
import { isPlainLeftClick, type PlainLeftClickEvent } from "./click";
import { canCloseConfirm } from "./confirm-dialog";
import { isCurrentPositionHost } from "./current-position";
import { flushSucceeded } from "./desktop-flush";
import { beginRead, endRead, getActiveReads, subscribeActiveReads } from "./inflight";
import { initiallyExpandedVersion } from "./release-notes";
import { isCurrentBook } from "./shelf";
import { TAG_TINTS, tagTint, tagTintClass } from "./tag-tint";
import { CHAPTER_SUMMARY_MESSAGE, canRequestChapterSummary } from "./writing-summary";
import { fileNameWithoutExtension, parseReferenceFrontmatter } from "./reference-frontmatter";
import { composeSearchConfigText, parseSearchKey } from "./search-key";
import { CONFIG_STALE_MESSAGE, configFileChanged } from "./config-file";
import { CONFIG_FILE_NAMES } from "@whispering233/ai-editor-shared/schemas";
import { CONFIG_FILE_ENTRIES, configFileEntry } from "./config-files";
import { fileDirty, fileEdited, fileFailed, fileLoaded, fileLoading, fileReloaded, fileSaveFailed, fileSaved, initialFileState, stateOf } from "./config-file-draft";

describe("novelRangeQuery", () => {
  it("都不给 ⇒ 空串（调用方据此不带 query）", () => {
    expect(novelRangeQuery(undefined)).toBe("");
    expect(novelRangeQuery({})).toBe("");
  });

  it("只给起点 / 只给终点 / 都给", () => {
    expect(novelRangeQuery({ fromChapterId: "ch-1" })).toBe("?from_chapter_id=ch-1");
    expect(novelRangeQuery({ toChapterId: "ch-3" })).toBe("?to_chapter_id=ch-3");
    expect(novelRangeQuery({ fromChapterId: "ch-1", toChapterId: "ch-3" })).toBe(
      "?from_chapter_id=ch-1&to_chapter_id=ch-3",
    );
  });

  it("章 id 做 URL 编码（不拼裸值）", () => {
    expect(novelRangeQuery({ fromChapterId: "ch 1&x" })).toBe("?from_chapter_id=ch%201%26x");
  });
});

describe("validateBookName（书名校验——防路径逃逸 + 非空）", () => {
  it.each<[string, string[], string | null]>([
    ["合法书名 → null（含首尾空白自动 trim）", ["我的小说", "  修仙之路  "], null],
    ["空 / 纯空白 → 请输入书名", ["", "   "], "请输入书名"],
    ["路径分隔符 / 或 \\ → 拒绝（buildWorkspacePath 拼目录名，防逃出工作区目录）", ["a/b", "a\\b"], "书名不能包含 /、\\ 或为 . / .."],
    ["纯点段（. / .. / ...）→ 拒绝", ["..", "..."], "书名不能包含 /、\\ 或为 . / .."],
    ["控制字符（U+0000-U+001F）→ 拒绝", ["a\u0000b", "a\u001fb"], "书名不能包含 /、\\ 或为 . / .."],
    ["含分隔符但 trim 后不改变判断（前后空白不误判）", [" 小说/续  "], "书名不能包含 /、\\ 或为 . / .."],
  ])("%s", (_title, inputs, expected) => {
    for (const input of inputs) expect(validateBookName(input)).toBe(expected);
  });
});

const base: PlainLeftClickEvent = {
  button: 0,
  metaKey: false,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
};

describe("isPlainLeftClick", () => {
  it("普通左键 → true", () => {
    expect(isPlainLeftClick(base)).toBe(true);
  });

  it.each<[string, PlainLeftClickEvent]>([
    ["中键", { ...base, button: 1 }],
    ["右键", { ...base, button: 2 }],
    ["Cmd / Meta", { ...base, metaKey: true }],
    ["Ctrl", { ...base, ctrlKey: true }],
    ["Shift", { ...base, shiftKey: true }],
    ["Alt", { ...base, altKey: true }],
    ["Ctrl + Shift", { ...base, ctrlKey: true, shiftKey: true }],
  ])("%s → false", (_name, event) => {
    expect(isPlainLeftClick(event)).toBe(false);
  });
});

describe("canCloseConfirm（确认框在途不可关）", () => {
  it("空闲时请求关闭 → 可以关", () => {
    expect(canCloseConfirm(false, false)).toBe(true);
  });

  it("在途时请求关闭 → 拦住（Esc / 遮罩 / 关闭钮一律不生效）", () => {
    expect(canCloseConfirm(true, false)).toBe(false);
  });

  it("请求打开（next = true）→ 不关，也不触发关闭动作", () => {
    expect(canCloseConfirm(false, true)).toBe(false);
    expect(canCloseConfirm(true, true)).toBe(false);
  });
});

describe("isCurrentPositionHost（当前位置仅章）", () => {
  it("chapter → true", () => {
    expect(isCurrentPositionHost("chapter")).toBe(true);
  });

  it("volume / scene → false（卷太粗、场景太碎）", () => {
    expect(isCurrentPositionHost("volume")).toBe(false);
    expect(isCurrentPositionHost("scene")).toBe(false);
  });
});

describe("flushSucceeded", () => {
  it("本页无保存动作（null）→ 成功", async () => {
    expect(await flushSucceeded(null)).toBe(true);
  });

  it("undefined / true → 成功", async () => {
    expect(await flushSucceeded(Promise.resolve(undefined))).toBe(true);
    expect(await flushSucceeded(Promise.resolve(true))).toBe(true);
  });

  it("false → 失败（页面失败分支的返回值）", async () => {
    expect(await flushSucceeded(Promise.resolve(false))).toBe(false);
  });

  it("reject → 失败（不外抛）", async () => {
    await expect(flushSucceeded(Promise.reject(new Error("保存失败")))).resolves.toBe(false);
  });
});

describe("在途读计数（GET in flight）", () => {
  it("begin / end 成对增减，且不会减到负数", () => {
    const base = getActiveReads();
    beginRead();
    expect(getActiveReads()).toBe(base + 1);
    beginRead();
    expect(getActiveReads()).toBe(base + 2);
    endRead();
    endRead();
    expect(getActiveReads()).toBe(base);
    endRead();
    expect(getActiveReads()).toBe(base);
  });

  it("订阅者在变化时被通知，注销后不再收到", () => {
    let calls = 0;
    const off = subscribeActiveReads(() => {
      calls += 1;
    });
    beginRead();
    expect(calls).toBe(1);
    endRead();
    expect(calls).toBe(2);
    off();
    beginRead();
    expect(calls).toBe(2);
    endRead();
  });
});

const NOTES = [
  { version: "0.0.74", date: "2026-11-28", highlights: ["甲"] },
  { version: "0.0.73", date: "2026-11-26", highlights: [] },
  { version: "0.0.72", date: "2026-11-26", highlights: ["乙"] },
];

describe("initiallyExpandedVersion", () => {
  it.each<[string, typeof NOTES, string | null, string | null]>([
    ["命中所装版本就展开它（不是恒展开第一条）", NOTES, "0.0.73", "0.0.73"],
    ["版本两侧写法不同也能命中（v 前缀归一）", NOTES, "v0.0.72", "0.0.72"],
    ["版本比 CHANGELOG 新（匹配不到）→ 展开第一条，而不是全折叠", NOTES, "0.0.99", "0.0.74"],
    ["拿不到 appVersion（非桌面形态 / 读失败）→ 展开第一条", NOTES, null, "0.0.74"],
    ["没有任何版本段 → null（界面显示占位，不炸）", [], "0.0.74", null],
  ])("%s", (_title, notes, appVersion, expected) => {
    expect(initiallyExpandedVersion(notes, appVersion)).toBe(expected);
  });
});

describe("isCurrentBook", () => {
  const book = {
    id: "proj-1",
    name: "同名书",
    path: "/root/books/同名书",
    updatedAt: "2026-09-01T10:00:00Z",
  };

  it("同 id → 当前书", () => {
    expect(isCurrentBook(book, { id: "proj-1" })).toBe(true);
  });

  it("id 不匹配即不高亮——即使 name 相同（同名不同 id 并存）", () => {
    expect(isCurrentBook(book, { id: "proj-2" })).toBe(false);
    expect(isCurrentBook({ ...book, id: "proj-2" }, { id: "proj-1" })).toBe(false);
  });

  it("未打开任何书（config = null）→ 无行高亮", () => {
    expect(isCurrentBook(book, null)).toBe(false);
  });
});

describe("tagTint：名称 → tint 稳定性", () => {
  it("同名恒同色、重复调用一致", () => {
    for (const name of ["主角", "宗门", "伏笔", "tag-a", "🍀"]) {
      expect(tagTint(name)).toBe(tagTint(name));
    }
  });

  it("固定值锁定（改哈希实现或色档顺序必须显式更新本断言——防「悄悄换色」）", () => {
    expect(tagTint("主角")).toBe("sky");
    expect(tagTint("宗门")).toBe("yellow");
    expect(tagTintClass("伏笔")).toBe("bg-tag-sage");
    const reached = new Set(Array.from({ length: 200 }, (_, i) => tagTint(`标签${i}`)));
    expect(reached.size).toBe(TAG_TINTS.length);
  });

  it("边界：空串/空白不抛错且稳定", () => {
    expect(tagTint("")).toBe(TAG_TINTS[0]);
    expect(tagTint("   ")).toBe(TAG_TINTS[0]);
    expect(tagTintClass("")).toBe(`bg-tag-${TAG_TINTS[0]}`);
  });

  it("trim 归一：前后空白不改变色调", () => {
    expect(tagTint(" 宗门 ")).toBe(tagTint("宗门"));
  });
});

describe("canRequestChapterSummary（按钮可点性）", () => {
  it("正文已落库且非空 → 可点", () => {
    expect(canRequestChapterSummary(1200)).toBe(true);
  });

  it("空章 / 正文未落库（charCount 0）→ 不可点（AI 读不到可摘的内容）", () => {
    expect(canRequestChapterSummary(0)).toBe(false);
  });
});

describe("CHAPTER_SUMMARY_MESSAGE（用户可见文案）", () => {
  it("是发给 AI 的一句普通用户消息（非空、提到「本章正文」与「摘要」）", () => {
    expect(CHAPTER_SUMMARY_MESSAGE.trim()).not.toBe("");
    expect(CHAPTER_SUMMARY_MESSAGE).toContain("本章正文");
    expect(CHAPTER_SUMMARY_MESSAGE).toContain("摘要");
  });
});

describe("parseReferenceFrontmatter（frontmatter title → 条目名，其余为正文）", () => {
  it("有 frontmatter：取 title 作条目名，正文 = 闭合行之后的部分", () => {
    const text = "---\ntitle: 五行考据\ntags: 设定\n---\n\n# 正文标题\n\n段落。";
    expect(parseReferenceFrontmatter("note.md", text)).toEqual({
      name: "五行考据",
      body: "\n# 正文标题\n\n段落。",
    });
  });

  it("无 frontmatter：条目名 = 文件名去扩展名，正文原样（含 CRLF 不改写）", () => {
    const text = "# 五行考据\r\n\r\n段落。";
    expect(parseReferenceFrontmatter("五行 考据.markdown", text)).toEqual({
      name: "五行 考据",
      body: text,
    });
  });

  it("frontmatter 未闭合（只有开头 `---`）：整篇当正文，不猜 frontmatter", () => {
    const text = "---\ntitle: 五行考据\n\n这就是正文";
    expect(parseReferenceFrontmatter("note.md", text)).toEqual({ name: "note", body: text });
  });

  it("title 带成对引号：剥引号（单双引号都认）", () => {
    expect(parseReferenceFrontmatter("a.md", '---\ntitle: "五行考据"\n---\n正文').name).toBe(
      "五行考据",
    );
    expect(parseReferenceFrontmatter("a.md", "---\ntitle: '灵感：雨夜'\n---\n正文").name).toBe(
      "灵感：雨夜",
    );
  });

  it("title 为空 / 只有键没值：回退文件名（不产生空名条目）", () => {
    expect(parseReferenceFrontmatter("note.md", "---\ntitle:\n---\n正文").name).toBe("note");
    expect(parseReferenceFrontmatter("note.md", '---\ntitle: ""\n---\n正文').name).toBe("note");
  });

  it("只有 frontmatter 没有正文：正文 = 空串（POST 不携带 content = 未写过）", () => {
    expect(parseReferenceFrontmatter("note.md", "---\ntitle: 空笔记\n---")).toEqual({
      name: "空笔记",
      body: "",
    });
  });

  it("frontmatter 里的 tags/category 不解析（有意口径：只认 title）", () => {
    const text = "---\ntags: 五行, 设定\ncategory: 素材摘抄\n---\n正文";
    expect(parseReferenceFrontmatter("note.md", text)).toEqual({ name: "note", body: "正文" });
  });
});

describe("fileNameWithoutExtension（文件名兜底名）", () => {
  it(".md / .markdown（不分大小写）去扩展名；无扩展名原样", () => {
    expect(fileNameWithoutExtension("note.md")).toBe("note");
    expect(fileNameWithoutExtension("note.MARKDOWN")).toBe("note");
    expect(fileNameWithoutExtension("note.txt")).toBe("note.txt");
  });

  it("去完为空（文件名就是 .md）→ 原名兜底，不产生空名", () => {
    expect(fileNameWithoutExtension(".md")).toBe(".md");
  });
});

describe("parseSearchKey", () => {
  it("空文本 / 全空白 → 未配置（空串）", () => {
    expect(parseSearchKey("")).toEqual({ ok: true, apiKey: "" });
    expect(parseSearchKey(" \n\t ")).toEqual({ ok: true, apiKey: "" });
  });

  it("正常文件 → 取出 apiKey", () => {
    expect(parseSearchKey('{ "apiKey": "sk-deepseek" }')).toEqual({ ok: true, apiKey: "sk-deepseek" });
  });

  it("缺 apiKey（空对象）→ 未配置（schema 里 apiKey 可选）", () => {
    expect(parseSearchKey("{}")).toEqual({ ok: true, apiKey: "" });
  });

  it("坏 JSON → 失败并给出原因", () => {
    const result = parseSearchKey('{ "apiKey": ');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain("JSON");
  });

  it("顶层非对象（数组 / 字符串 / null）→ 失败", () => {
    for (const text of ["[]", '"sk-x"', "null", "42"]) {
      const result = parseSearchKey(text);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.reason).toContain("对象");
    }
  });

  it("apiKey 非字符串 → 失败", () => {
    const result = parseSearchKey('{ "apiKey": 123 }');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain("apiKey");
  });

  it("带未知键仍能读出 apiKey（未知键的拒绝权归服务端 strict 校验）", () => {
    expect(parseSearchKey('{ "apiKey": "sk-x", "extra": 1 }')).toEqual({ ok: true, apiKey: "sk-x" });
  });
});

describe("composeSearchConfigText", () => {
  it("单键 JSON（去首尾空白 + 两空格缩进）", () => {
    expect(composeSearchConfigText("  sk-deepseek \n")).toBe('{\n  "apiKey": "sk-deepseek"\n}');
  });

  it("空串仍是合法文件（= 未配置），可被自身读回", () => {
    const text = composeSearchConfigText("");
    expect(parseSearchKey(text)).toEqual({ ok: true, apiKey: "" });
  });
});

describe("configFileChanged：配置文本快照比对", () => {
  it("逐字相同 = 未被改过", () => {
    expect(configFileChanged("{}", "{}")).toBe(false);
    expect(configFileChanged("", "")).toBe(false);
  });

  it("逐字不同 = 已被其他入口改过（含仅空白 / 仅换行 / 仅注释）", () => {
    expect(configFileChanged("{}", "{ }")).toBe(true);
    expect(configFileChanged('{"a":1}', '{"a":1}\n')).toBe(true);
    expect(configFileChanged("", "// 手写注释\n{}")).toBe(true);
  });

  it("提示文案指路「重新读取」", () => {
    expect(CONFIG_STALE_MESSAGE).toContain("重新读取");
  });
});

describe("本机配置文件清单", () => {
  it("与 shared CONFIG_FILE_NAMES 逐字同序（新增文件必须两处同时改）", () => {
    expect(CONFIG_FILE_ENTRIES.map((entry) => entry.name)).toEqual([...CONFIG_FILE_NAMES]);
  });

  it("每个文件项都有非空标签与说明", () => {
    for (const entry of CONFIG_FILE_ENTRIES) {
      expect(entry.label.trim()).not.toBe("");
      expect(entry.hint.trim()).not.toBe("");
    }
  });

  it("configFileEntry 按名字查，未知名字返回 undefined", () => {
    expect(configFileEntry("auth.json")?.label).toBe("凭据");
    expect(configFileEntry("../package.json")).toBeUndefined();
  });
});

describe("配置文件草稿状态", () => {
  it("首次加载：draft = saved = 服务端内容，未脏", () => {
    const state = fileLoaded(fileLoading(initialFileState), { exists: true, content: '{"a":1}' });
    expect(state.status).toBe("ready");
    expect(state.draft).toBe('{"a":1}');
    expect(fileDirty(state)).toBe(false);
  });

  it("编辑后变脏；保存成功后 draft 成为新基准", () => {
    const edited = fileEdited(fileLoaded(initialFileState, { exists: true, content: "a" }), "ab");
    expect(fileDirty(edited)).toBe(true);
    const saved = fileSaved(edited);
    expect(saved.saved).toBe("ab");
    expect(saved.exists).toBe(true);
    expect(fileDirty(saved)).toBe(false);
  });

  it("已有草稿时再次加载不覆盖用户输入（切 tab 回来的场景）", () => {
    const edited = fileEdited(fileLoaded(initialFileState, { exists: true, content: "server" }), "local-edit");
    const reloaded = fileLoaded(edited, { exists: true, content: "server-2" });
    expect(reloaded.draft).toBe("local-edit");
    expect(reloaded.saved).toBe("server-2");
    expect(fileDirty(reloaded)).toBe(true);
  });

  it("显式重新读取：用磁盘原文覆盖草稿（与再次加载相反），基准同步且不改入参", () => {
    const edited = fileEdited(fileLoaded(initialFileState, { exists: true, content: "old" }), "local-edit");
    const reloaded = fileReloaded({ exists: true, content: "server-2" });
    expect(reloaded.status).toBe("ready");
    expect(reloaded.draft).toBe("server-2");
    expect(reloaded.saved).toBe("server-2");
    expect(fileDirty(reloaded)).toBe(false);
    expect(edited.draft).toBe("local-edit");

    const missing = fileReloaded({ exists: false, content: "" });
    expect(missing.exists).toBe(false);
    expect(fileDirty(missing)).toBe(false);
  });

  it("保存失败保留 draft，只挂错误文案", () => {
    const edited = fileEdited(fileLoaded(initialFileState, { exists: false, content: "" }), "{ 坏 JSON");
    const failed = fileSaveFailed(edited, "settings.json 不是合法 JSON");
    expect(failed.draft).toBe("{ 坏 JSON");
    expect(failed.error).toContain("不是合法 JSON");
    expect(fileDirty(failed)).toBe(true);
  });

  it("拉取失败进入 error 态；已有草稿的槽位不会被拉取态覆盖", () => {
    const failed = fileFailed(fileLoading(initialFileState), "读不到");
    expect(failed.status).toBe("error");
    expect(failed.error).toBe("读不到");

    const ready = fileLoaded(initialFileState, { exists: true, content: "x" });
    expect(fileLoading(ready)).toBe(ready);
  });

  it("stateOf：未访问过的文件返回初始态，且状态更新从不就地改写它", () => {
    const state = stateOf({}, "auth.json");
    expect(state).toEqual(initialFileState);
    fileEdited(state, "改了");
    fileLoaded(state, { exists: true, content: "x" });
    expect(initialFileState.draft).toBe("");
    expect(initialFileState.status).toBe("idle");
  });
});
