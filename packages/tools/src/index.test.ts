import { describe, expect, it } from "vitest";
import {ANNOTATION_BODY_MAX_CHARS, ANNOTATION_MAX_PER_SUBMISSION, ANNOTATION_QUOTE_MAX_CHARS, AUTO_TOOLS, CHARACTER_PRIORITIES, CHARACTER_PRIORITY_LABELS, COMMON_TOOLS, DEDUCTION_CANDIDATES_PER_ROUND, ANNOTATION_TOOLS,
  DEDUCTION_TOOLS, DEDUCTION_CHAPTER_COUNT_MAX, DEDUCTION_CHAPTER_COUNT_MIN, DEFAULT_HALF_LIFE, MAX_CHAPTER_RESULT_SUMMARY_CHARS, MAX_DEDUCTION_LABEL_CHARS, MAX_ENTITY_LIST_LIMIT, MAX_FEEDBACK_DIMENSIONS, MAX_NODE_SUMMARY_CHARS, MAX_NODE_TITLE_CHARS, MAX_PRACTICE_BRIEF_CHARS, MAX_PRACTICE_TOPIC_CHARS, PRACTICE_TOOLS, PROPOSAL_TOOLS, TOOL_SCOPES } from "@whispering233/ai-editor-shared";
import * as m from "./index";

describe("@whispering233/ai-editor-tools 入口冒烟", () => {
  it("可正常导入：注册表/上下文/工具 API 导出，且查询/分析/伏笔/提案工具已注册", () => {
    expect(typeof m.registerTool).toBe("function");
    expect(typeof m.registerTools).toBe("function");
    expect(typeof m.getTool).toBe("function");
    expect(typeof m.listTools).toBe("function");
    expect(typeof m.runGetEntity).toBe("function");
    expect(typeof m.runSearchEntities).toBe("function");
    expect(typeof m.runQueryRelationships).toBe("function");
    expect(typeof m.runGetOutline).toBe("function");
    expect(typeof m.runGetOutlinePath).toBe("function");
    expect(typeof m.runComputeState).toBe("function");
    expect(typeof m.runGetDeltaHistory).toBe("function");
    expect(typeof m.runGetEntitySummary).toBe("function");
    expect(typeof m.runSearchManuscript).toBe("function");
    expect(typeof m.runProposeCreateEntity).toBe("function");
    expect(typeof m.runProposeAddDelta).toBe("function");
    expect(typeof m.runProposeAdvanceHook).toBe("function");
    expect(m.toolCount()).toBe(51);
    expect(m.getTool("get_entity")).toBeDefined();
    expect(m.getTool("get_chapter_text")!.permission).toBe("auto");
    expect(m.getTool("search_manuscript")!.permission).toBe("auto");
    const chapterTextDescription = m.getTool("get_chapter_text")!.description;
    const descriptionNumbers = chapterTextDescription.match(/\d{4,}/g) ?? [];
    expect(new Set(descriptionNumbers)).toEqual(
      new Set([String(m.DEFAULT_TEXT_PAGE_CHARS), String(m.MAX_TEXT_PAGE_CHARS)]),
    );
    for (const name of ["get_practice_sample", "get_practice_draft", "get_free_draft", "get_style_notes"]) {
      const practiceDescription = m.getTool(name)!.description;
      expect(new Set(practiceDescription.match(/\d{4,}/g) ?? [])).toEqual(
        new Set([String(m.DEFAULT_TEXT_PAGE_CHARS), String(m.MAX_TEXT_PAGE_CHARS)]),
      );
    }
    const webSearchDescription = m.getTool("web_search")!.description;
    expect(new Set(webSearchDescription.match(/\d+/g) ?? [])).toEqual(
      new Set([
        String(m.MAX_SEARCH_QUERY_CHARS),
        String(m.DEFAULT_SEARCH_RESULT_COUNT),
        String(m.MAX_SEARCH_RESULT_COUNT),
        String(m.MAX_SEARCH_SUMMARY_CHARS),
      ]),
    );
    for (const hint of ["site:", "-site:", "after:", "lang:", "need_content", "truncated", "fetch_content", "DeepSeek"]) {
      expect(webSearchDescription).toContain(hint);
    }
    expect(m.getTool("web_search")!.scope).toBe("common");
    expect(m.getTool("web_search")!.permission).toBe("auto");
    expect(typeof m.runWebSearch).toBe("function");
    const fetchDescription = m.getTool("fetch_content")!.description;
    expect(new Set(fetchDescription.match(/\d+/g) ?? [])).toEqual(new Set([String(m.MAX_FETCH_URL_CHARS)]));
    for (const hint of ["web_search", "http/https", "截断", "只读", "无缓存", "DeepSeek"]) {
      expect(fetchDescription).toContain(hint);
    }
    expect(m.getTool("fetch_content")!.scope).toBe("common");
    expect(m.getTool("fetch_content")!.permission).toBe("auto");
    expect(typeof m.runFetchContent).toBe("function");
    const manuscriptSearchDescription = m.getTool("search_manuscript")!.description;
    expect(new Set(manuscriptSearchDescription.match(/\d+/g) ?? [])).toEqual(
      new Set([String(m.MAX_MANUSCRIPT_SEARCH_HITS), String(m.MANUSCRIPT_SNIPPET_WINDOW_CHARS)]),
    );
    expect(manuscriptSearchDescription).toContain("query 必填");
    const entitySearchDescription = m.getTool("search_entities")!.description;
    expect(new Set(entitySearchDescription.match(/\d+/g) ?? [])).toEqual(new Set([String(MAX_ENTITY_LIST_LIMIT)]));
    expect(entitySearchDescription).toContain("省略或空串");
    const outlineSearchDescription = m.getTool("search_outline")!.description;
    expect(new Set(outlineSearchDescription.match(/\d+/g) ?? [])).toEqual(
      new Set([String(m.MAX_OUTLINE_SEARCH_LIMIT), String(m.OUTLINE_SEARCH_SNIPPET_CHARS)]),
    );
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
    for (const name of ["submit_style_feedback", "submit_free_feedback"]) {
      expect(m.getTool(name)!.description).toContain(`dimensions 最多 ${MAX_FEEDBACK_DIMENSIONS} 个维度`);
    }
    const topicDescription = m.getTool("submit_practice_topic")!.description;
    expect(topicDescription).toContain(`不超过 ${MAX_PRACTICE_TOPIC_CHARS} 字`);
    expect(topicDescription).toContain(`不超过 ${MAX_PRACTICE_BRIEF_CHARS} 字`);
    expect(topicDescription).toContain("该篇题目已存在时本工具会失败");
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
    expect(submitDeductionDescription).toContain("不要提供 id / ord");
    expect(m.getTool("submit_deduction_round")!.deductionExclusive).toBe(true);
    expect(m.getTool("submit_deduction_round")!.permission).toBe("auto");
    expect(m.getTool("submit_deduction_round")!.scope).toBe("novel");
    const submitAnnotationsDescription = m.getTool("submit_annotations")!.description;
    expect(new Set(submitAnnotationsDescription.match(/\d+/g) ?? [])).toEqual(
      new Set([
        String(ANNOTATION_QUOTE_MAX_CHARS),
        String(ANNOTATION_BODY_MAX_CHARS),
        String(ANNOTATION_MAX_PER_SUBMISSION),
      ]),
    );
    expect(submitAnnotationsDescription).toContain("不要用工具改写正文");
    expect(m.getTool("submit_annotations")!.annotationExclusive).toBe(true);
    expect(m.getTool("submit_annotations")!.permission).toBe("auto");
    expect(m.getTool("submit_annotations")!.scope).toBe("novel");
    const hookHealthDescription = m.getTool("analyze_hook_health")!.description;
    for (const [timing, chapters] of Object.entries(DEFAULT_HALF_LIFE)) {
      expect(hookHealthDescription).toContain(`${timing}=${chapters}`);
    }
    expect(hookHealthDescription).toContain("written_unresolved");
    expect(hookHealthDescription).toContain("overdue");
    expect(hookHealthDescription).toContain("时间衰减");
    const referenceSearchDescription = m.getTool("search_references")!.description;
    expect(referenceSearchDescription).toContain("body");
    expect(referenceSearchDescription).toContain("snippet");
    expect(referenceSearchDescription).toContain("只搜名字与标签");
    const priorityPairs = CHARACTER_PRIORITIES.map((key) => `${key}(${CHARACTER_PRIORITY_LABELS[key]})`).join("/");
    for (const name of ["propose_create_entity", "propose_update_entity"]) {
      const description = m.getTool(name)!.description;
      expect(description).toContain(`priority=${priorityPairs}`);
      expect(description).toContain("省略或 null = 未分级");
    }
    expect(m.getTool("propose_create_entity")!.description).not.toContain("role/status");
    expect(m.getTool("propose_create_entity")!.description).toContain("角色 role/priority");
    expect(m.getTool("propose_create_entity")!.permission).toBe("proposal");
    expect(m.getTool("propose_abandon_hook")!.permission).toBe("proposal");
    expect(m.getTool("propose_reorder_timepoints")!.permission).toBe("proposal");
    expect(m.getTool("propose_update_outline_node")!.permission).toBe("proposal");
    expect(m.getTool("propose_update_outline_node")!.description).toContain(
      `最长 ${MAX_CHAPTER_RESULT_SUMMARY_CHARS} 字`,
    );
    expect(m.getTool("get_outline")!.description).toContain("result_summary");
    expect(m.getTool("get_outline")!.description).toContain("先读它");
    expect(m.getTool("propose_update_outline_node")!.description).toContain("回填");
    for (const hint of ["depth=1（缺省）", "depth=2", "depth=3", "volume_id", "不返回 updatedAt"]) {
      expect(m.getTool("get_outline")!.description).toContain(hint);
    }
    expect(PROPOSAL_TOOLS.length).toBe(17);
    for (const name of PROPOSAL_TOOLS) {
      expect(m.getTool(name)).toBeDefined();
    }
  });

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
