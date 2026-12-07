// 冒烟测试：验证 @whispering233/ai-editor-tools 入口可正常导入（T0.3 语义）
// 冒烟断言为新入口形态：注册表 API + 工具副作用注册（查询 12 + 分析 5 +
// S6.5 伏笔 5 + S6.6 提案 17 + S6.7 卡 12.9（get_chapter_text）1 + D4（get_deduction_marks）1
// + 练习 7（四读三写，scope = practice）+ 通用 2（web_search / fetch_content，scope = common）
// + 剧情推演 1（submit_deduction_round，scope = novel + deductionExclusive）
// + 段落批注 1（submit_annotations，scope = novel + annotationExclusive）= 51 个；执行 13 个不暴露）；
// workspace 依赖 @whispering233/ai-editor-db / @whispering233/ai-editor-shared 解析由 import 在编译/运行期验证
import { describe, expect, it } from "vitest";
import {ANNOTATION_BODY_MAX_CHARS, ANNOTATION_MAX_PER_SUBMISSION, ANNOTATION_QUOTE_MAX_CHARS, AUTO_TOOLS, CHARACTER_PRIORITIES, CHARACTER_PRIORITY_LABELS, COMMON_TOOLS, DEDUCTION_CANDIDATES_PER_ROUND, ANNOTATION_TOOLS,
  DEDUCTION_TOOLS, DEDUCTION_CHAPTER_COUNT_MAX, DEDUCTION_CHAPTER_COUNT_MIN, DEFAULT_HALF_LIFE, MAX_CHAPTER_RESULT_SUMMARY_CHARS, MAX_DEDUCTION_LABEL_CHARS, MAX_ENTITY_LIST_LIMIT, MAX_FEEDBACK_DIMENSIONS, MAX_NODE_SUMMARY_CHARS, MAX_NODE_TITLE_CHARS, MAX_PRACTICE_BRIEF_CHARS, MAX_PRACTICE_TOPIC_CHARS, PRACTICE_TOOLS, PROPOSAL_TOOLS, TOOL_SCOPES } from "@whispering233/ai-editor-shared";
import * as m from "./index";

describe("@whispering233/ai-editor-tools 入口冒烟", () => {
  it("可正常导入：注册表/上下文/工具 API 导出，且查询/分析/伏笔/提案工具已注册", () => {
 // registry API
    expect(typeof m.registerTool).toBe("function");
    expect(typeof m.registerTools).toBe("function");
    expect(typeof m.getTool).toBe("function");
    expect(typeof m.listTools).toBe("function");
 // 查询工具实现导出（S6.3）
    expect(typeof m.runGetEntity).toBe("function");
    expect(typeof m.runSearchEntities).toBe("function");
    expect(typeof m.runQueryRelationships).toBe("function");
    expect(typeof m.runGetOutline).toBe("function");
    expect(typeof m.runGetOutlinePath).toBe("function");
    expect(typeof m.runComputeState).toBe("function");
    expect(typeof m.runGetDeltaHistory).toBe("function");
    expect(typeof m.runGetEntitySummary).toBe("function");
    expect(typeof m.runSearchManuscript).toBe("function"); // 正文检索（search_manuscript）
 // 提案工具实现导出（S6.6）
    expect(typeof m.runProposeCreateEntity).toBe("function");
    expect(typeof m.runProposeAddDelta).toBe("function");
    expect(typeof m.runProposeAdvanceHook).toBe("function");
 // 入口副作用注册：查询 13 + 分析 5 + 伏笔 5 + 提案 17 + 练习 7 + 通用 2 + 推演 1 + 批注 1 = 51 个（含 get_chapter_text 正文只读 + get_deduction_marks 推演边界 + search_outline 大纲检索 + search_manuscript 正文检索）
    expect(m.toolCount()).toBe(51);
    expect(m.getTool("get_entity")).toBeDefined();
    expect(m.getTool("get_chapter_text")!.permission).toBe("auto"); // 正文只读：自动权限
    expect(m.getTool("search_manuscript")!.permission).toBe("auto"); // 正文检索：只读、自动权限
 // 分页数值防漂移：description 由 query/manuscript.ts 的常量插值生成
    const chapterTextDescription = m.getTool("get_chapter_text")!.description;
    const descriptionNumbers = chapterTextDescription.match(/\d{4,}/g) ?? [];
    // 描述里 4 位以上的数字集合必须恰好 = {缺省, 上限}：既证两个常量真的进了描述，
    // 也挡住任何手写数值（如残留的「上限 20000」）——改为硬编码 / 改了值没同步，此处报红
    expect(new Set(descriptionNumbers)).toEqual(
      new Set([String(m.DEFAULT_TEXT_PAGE_CHARS), String(m.MAX_TEXT_PAGE_CHARS)]),
    );
 // 练习工具分页描述同源：同两个常量（文本分页预算单源），同样挡住手写数字与值改了没同步
    for (const name of ["get_practice_sample", "get_practice_draft", "get_free_draft", "get_style_notes"]) {
      const practiceDescription = m.getTool(name)!.description;
      expect(new Set(practiceDescription.match(/\d{4,}/g) ?? [])).toEqual(
        new Set([String(m.DEFAULT_TEXT_PAGE_CHARS), String(m.MAX_TEXT_PAGE_CHARS)]),
      );
    }
 // 检索上限防漂移：web_search 的 description 与 schema 共用 schemas/web-search.ts 的常量——
 // 描述里出现的**任何**数字必须恰好 ⊆ {query 上限, 缺省条数, 条数上限, 摘要异常上限}（手写数值 / 值改了没同步即报红）
    const webSearchDescription = m.getTool("web_search")!.description;
    expect(new Set(webSearchDescription.match(/\d+/g) ?? [])).toEqual(
      new Set([
        String(m.MAX_SEARCH_QUERY_CHARS),
        String(m.DEFAULT_SEARCH_RESULT_COUNT),
        String(m.MAX_SEARCH_RESULT_COUNT),
        String(m.MAX_SEARCH_SUMMARY_CHARS),
      ]),
    );
    // 模型得知这些信息的唯一渠道是描述本身：过滤语法 / 不返正文 / 摘要仅异常上限 / 全文走 fetch_content / 隐私面 / 未配备 key 报错
    for (const hint of ["site:", "-site:", "after:", "lang:", "need_content", "truncated", "fetch_content", "DeepSeek"]) {
      expect(webSearchDescription).toContain(hint);
    }
    expect(m.getTool("web_search")!.scope).toBe("common"); // 两种工作区都注册
    expect(m.getTool("web_search")!.permission).toBe("auto");
    expect(typeof m.runWebSearch).toBe("function");
 // 抓取上限防漂移：fetch_content 的 description 由 schemas/fetch.ts 的 MAX_FETCH_URL_CHARS 插值——
 // 描述里出现的**任何**数字必须恰好 ⊆ {URL 上限}（手写数值 / 值改了没同步即报红）
    const fetchDescription = m.getTool("fetch_content")!.description;
    expect(new Set(fetchDescription.match(/\d+/g) ?? [])).toEqual(new Set([String(m.MAX_FETCH_URL_CHARS)]));
    // 「先搜索再抓」与「只读无缓存」必须写在描述里（模型得知它们的唯一渠道）
    for (const hint of ["web_search", "http/https", "截断", "只读", "无缓存", "DeepSeek"]) {
      expect(fetchDescription).toContain(hint);
    }
    expect(m.getTool("fetch_content")!.scope).toBe("common");
    expect(m.getTool("fetch_content")!.permission).toBe("auto");
    expect(typeof m.runFetchContent).toBe("function");
 // 检索上限防漂移：search_manuscript 的 description 由 query/manuscript.ts 的常量插值——
 // 描述里出现的**任何**数字必须恰好 ⊆ {单页章数上限, 片段窗宽}（手写数值 / 值改了没同步即报红）
    const manuscriptSearchDescription = m.getTool("search_manuscript")!.description;
    expect(new Set(manuscriptSearchDescription.match(/\d+/g) ?? [])).toEqual(
      new Set([String(m.MAX_MANUSCRIPT_SEARCH_HITS), String(m.MANUSCRIPT_SNIPPET_WINDOW_CHARS)]),
    );
 // 模型得知「query 必填」与「只搜正文」的唯一渠道是描述本身
    expect(manuscriptSearchDescription).toContain("query 必填");
 // 实体列表上限防漂移：search_entities 的 description 由 shared MAX_ENTITY_LIST_LIMIT 插值——
 // 描述里出现的**任何**数字必须恰好 ⊆ {条数上限}（手写数值 / 值改了没同步即报红）
    const entitySearchDescription = m.getTool("search_entities")!.description;
    expect(new Set(entitySearchDescription.match(/\d+/g) ?? [])).toEqual(new Set([String(MAX_ENTITY_LIST_LIMIT)]));
    // 模型得知「不传 query 也能列全」的唯一渠道是描述本身
    expect(entitySearchDescription).toContain("省略或空串");
    // 大纲检索防漂移：description 的数字必须是 query/outline.ts 的两个常量（分页上限 / 片段窗宽）
    const outlineSearchDescription = m.getTool("search_outline")!.description;
    expect(new Set(outlineSearchDescription.match(/\d+/g) ?? [])).toEqual(
      new Set([String(m.MAX_OUTLINE_SEARCH_LIMIT), String(m.OUTLINE_SEARCH_SNIPPET_CHARS)]),
    );
    // 「至少一个条件」/ 命中面 / 分页字段是模型得知它们的唯一渠道
    for (const hint of [
      "至少一个条件",
      "result_summary",
      "tags",
      "volume_id",
      "chapterNumber",
      "volumeTitle",
      "truncated",
      "next_offset",
    ]) {
      expect(outlineSearchDescription).toContain(hint);
    }
    expect(m.getTool("search_outline")!.permission).toBe("auto");
    expect(m.getTool("search_outline")!.scope).toBe("novel");
    expect(typeof m.runSearchOutline).toBe("function");
 // 维度上限防漂移：两个提交点评卡的 description 由 shared MAX_FEEDBACK_DIMENSIONS 插值生成
    for (const name of ["submit_style_feedback", "submit_free_feedback"]) {
      expect(m.getTool(name)!.description).toContain(`dimensions 最多 ${MAX_FEEDBACK_DIMENSIONS} 个维度`);
    }
 // 题目 / 写作要求上限防漂移：submit_practice_topic 的 description 由 shared 常量插值生成
    const topicDescription = m.getTool("submit_practice_topic")!.description;
    expect(topicDescription).toContain(`不超过 ${MAX_PRACTICE_TOPIC_CHARS} 字`);
    expect(topicDescription).toContain(`不超过 ${MAX_PRACTICE_BRIEF_CHARS} 字`);
 // 题目非空拒写是**实现层守卫**（schema 拦不住）——描述必须把失败条件告诉模型，否则它会重试到死
    expect(topicDescription).toContain("该篇题目已存在时本工具会失败");
 // 推演提交工具：候选数 / 走向标签 / 章数 / 章标题与摘要上限全部由 shared 常量插值——
 // 描述里出现的**任何**数字必须恰好 ⊆ 该常量集合（手写数值 / 值改了没同步即报红）
    const submitDeductionDescription = m.getTool("submit_deduction_round")!.description;
    expect(new Set(submitDeductionDescription.match(/\d+/g) ?? [])).toEqual(
      new Set([
        String(DEDUCTION_CANDIDATES_PER_ROUND),
        String(MAX_DEDUCTION_LABEL_CHARS),
        String(DEDUCTION_CHAPTER_COUNT_MIN),
        String(DEDUCTION_CHAPTER_COUNT_MAX),
        String(MAX_NODE_TITLE_CHARS),
        String(MAX_NODE_SUMMARY_CHARS),
      ]),
    );
    // 「模型不得提供 id / ord」是模型唯一的告知渠道（schema 只能默默拒绝）
    expect(submitDeductionDescription).toContain("不要提供 id / ord");
    // 装配标记：普通聊天不注册它（装配轴 = ToolContext.deduction，非 scope）；权限为自动级（推演不是提案）
    expect(m.getTool("submit_deduction_round")!.deductionExclusive).toBe(true);
    expect(m.getTool("submit_deduction_round")!.permission).toBe("auto");
    expect(m.getTool("submit_deduction_round")!.scope).toBe("novel");
 // 批注提交工具：三个上限全部由 shared 常量插值——描述里的任何数字必须 ⊆ 该常量集合
    const submitAnnotationsDescription = m.getTool("submit_annotations")!.description;
    expect(new Set(submitAnnotationsDescription.match(/\d+/g) ?? [])).toEqual(
      new Set([
        String(ANNOTATION_QUOTE_MAX_CHARS),
        String(ANNOTATION_BODY_MAX_CHARS),
        String(ANNOTATION_MAX_PER_SUBMISSION),
      ]),
    );
    // 「不要用工具改写正文」是模型唯一的告知渠道（工具面里没有写正文的工具，但要说清楚）
    expect(submitAnnotationsDescription).toContain("不要用工具改写正文");
    // 装配标记：只在带 context.annotation_review 的那一轮存在（判据不是 scope）
    expect(m.getTool("submit_annotations")!.annotationExclusive).toBe(true);
    expect(m.getTool("submit_annotations")!.permission).toBe("auto");
    expect(m.getTool("submit_annotations")!.scope).toBe("novel");
 // 半衰期缺省映射防漂移：description 由 shared DEFAULT_HALF_LIFE 插值生成——
 // 改成手写数字 / 值改了没同步，逐项比对即报红
    const hookHealthDescription = m.getTool("analyze_hook_health")!.description;
    for (const [timing, chapters] of Object.entries(DEFAULT_HALF_LIFE)) {
      expect(hookHealthDescription).toContain(`${timing}=${chapters}`);
    }
 // written_unresolved 与 overdue 名近义反：模型必须能从描述知道两者口径不同（时间衰减 vs 写作进度）
    expect(hookHealthDescription).toContain("written_unresolved");
    expect(hookHealthDescription).toContain("overdue");
    expect(hookHealthDescription).toContain("时间衰减");
 // search_references 的 body 语义与代价（全表扫）+ 缺省行为（只搜名字与标签）必须写在描述里
    const referenceSearchDescription = m.getTool("search_references")!.description;
    expect(referenceSearchDescription).toContain("body");
    expect(referenceSearchDescription).toContain("snippet");
    expect(referenceSearchDescription).toContain("只搜名字与标签");
 // 角色优先级档防漂移：两处实体提案 description 的档位片段由 shared 常量插值生成——
 // 期望值现算于常量（不手抄中文 / 不复述清单）；改成手写、漏一档、顺序漂移，逐项比对即报红
    const priorityPairs = CHARACTER_PRIORITIES.map((key) => `${key}(${CHARACTER_PRIORITY_LABELS[key]})`).join("/");
    for (const name of ["propose_create_entity", "propose_update_entity"]) {
      const description = m.getTool(name)!.description;
      expect(description).toContain(`priority=${priorityPairs}`);
      expect(description).toContain("省略或 null = 未分级");
    }
 // 已移除字段（REMOVED_CHARACTER_FIELDS 会拒）不得作为角色 data 示例：旧文案会把模型引向必然失败
    expect(m.getTool("propose_create_entity")!.description).not.toContain("role/status");
 // 正向钉住「已分级字段示例」本身（防整段示例被删而无感）：create 侧必须给出可用的角色字段示例
    expect(m.getTool("propose_create_entity")!.description).toContain("角色 role/priority");
 // 提案类工具权限为 PROPOSAL（「提案类（需确认）」）
    expect(m.getTool("propose_create_entity")!.permission).toBe("proposal");
    expect(m.getTool("propose_abandon_hook")!.permission).toBe("proposal");
    expect(m.getTool("propose_reorder_timepoints")!.permission).toBe("proposal");
    expect(m.getTool("propose_update_outline_node")!.permission).toBe("proposal");
 // 字长上限防漂移：description 由 shared 常量插值生成（模型看到的数字与 schema 同源）
    expect(m.getTool("propose_update_outline_node")!.description).toContain(
      `最长 ${MAX_CHAPTER_RESULT_SUMMARY_CHARS} 字`,
    );
 // 摘要指路：模型必须能从 description 知道「实际摘要存在」与「何时去读 / 何时回填」
 // （按 `20-context.md` §3，领域工具用法归工具说明，不写进内核提示词）
    expect(m.getTool("get_outline")!.description).toContain("result_summary");
    expect(m.getTool("get_outline")!.description).toContain("先读它");
    expect(m.getTool("propose_update_outline_node")!.description).toContain("回填");
 // 分层语义写在描述里：模型得知「缺省只回卷」与千章用法（地图 → 按卷放大）的唯一渠道；
 // 「不返 updatedAt」也要说，否则模型会等一个不存在的字段
    for (const hint of ["depth=1（缺省）", "depth=2", "depth=3", "volume_id", "不返回 updatedAt"]) {
      expect(m.getTool("get_outline")!.description).toContain(hint);
    }
 // 全部提案工具注册（`PROPOSAL_TOOLS` 常量与注册表一致；含 propose_create_reference）
    expect(PROPOSAL_TOOLS.length).toBe(17);
    for (const name of PROPOSAL_TOOLS) {
      expect(m.getTool(name)).toBeDefined();
    }
  });

 // 跨包单源守卫：shared 的工具目录常量（AUTO_TOOLS + COMMON_TOOLS + PRACTICE_TOOLS + PROPOSAL_TOOLS）与 registry 事实源必须**同集**——
 // 新增工具只改 registry 不改 shared 常量（或反之）时，此处报红（此前两者无同步守卫，目录常量曾静默漂移）。
 // EXECUTOR_TOOLS 不参与：执行类工具**不注册 registry**（LLM 不可见，见 ./index.js 头注释）。
 // 断言放本文件而非 registry.test.ts：后者会注册 4 个测试辅助工具，listTools 并非纯目录。
  it("shared 工具目录常量与 registry 注册表同集（无遗漏 / 无多余）", () => {
    const registered = new Set(m.listTools().map((tool) => tool.name));
    expect(registered).toEqual(
      new Set([
        ...AUTO_TOOLS,
        ...COMMON_TOOLS,
        ...PRACTICE_TOOLS,
        ...DEDUCTION_TOOLS,
        ...ANNOTATION_TOOLS,
        ...PROPOSAL_TOOLS,
      ]),
    );
  });

 // 工具 scope（工作区作用域，2026-10）：小说侧工具全为 novel（逐名对账，不用「长度相等」代替）
 // + 练习七个为 practice（**scope 标错任一侧，逐名集合对账即报红**）。
  it("scope 无遗漏：每个已注册工具的 scope 合法，novel 集合 = 既有 39 个 + 推演 1 个 + 批注 1 个、practice 集合 = 练习七个（逐名相等）", () => {
    const legacyToolNames = [
      "analyze_consistency",
      "analyze_hook_health",
      "compute_state",
      "detect_conflicts",
      "detect_hook_conflicts",
      "find_hook_opportunities",
      "find_orphan_elements",
      "get_chapter_text",
      "get_deduction_marks",
      "get_delta_history",
      "get_entity",
      "get_entity_summary",
      "get_outline",
      "get_outline_path",
      "propose_abandon_hook",
      "propose_add_delta",
      "propose_add_relation",
      "propose_advance_hook",
      "propose_create_entity",
      "propose_create_hook",
      "propose_create_reference",
      "propose_delete_entity",
      "propose_delete_node",
      "propose_move_node",
      "propose_outline_node",
      "propose_remove_relation",
      "propose_reorder_timepoints",
      "propose_resolve_hook",
      "propose_update_entity",
      "propose_update_hook",
      "propose_update_outline_node",
      "query_relationships",
      "search_entities",
      "search_manuscript",
      "search_outline",
      "search_references",
      "submit_annotations",
      "submit_deduction_round",
      "suggest_connections",
      "suggest_hook_payoff",
      "trace_hook_lifecycle",
      "trace_plot_paths",
    ];
    const tools = m.listTools();
    for (const tool of tools) {
      expect(TOOL_SCOPES, `工具 ${tool.name} 的 scope 非法`).toContain(tool.scope);
    }
    expect(tools.filter((tool) => tool.scope === "novel").map((tool) => tool.name)).toEqual(legacyToolNames);
    expect(tools.filter((tool) => tool.scope === "practice").map((tool) => tool.name)).toEqual([...PRACTICE_TOOLS].sort());
    expect(tools.filter((tool) => tool.scope === "common").map((tool) => tool.name)).toEqual([...COMMON_TOOLS].sort());
    expect(tools).toHaveLength(legacyToolNames.length + PRACTICE_TOOLS.length + COMMON_TOOLS.length);
  });
});
