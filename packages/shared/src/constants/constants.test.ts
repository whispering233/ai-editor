// 常量断言测试（T1.2）：常量集与文档逐一核对
// 文档来源：关系类型表、hook 字段、half_life 映射、工具目录
import { describe, expect, expectTypeOf, it } from "vitest";
import type { EntityType } from "../types/entity.js";
import type { ToolScope } from "./tool.js";
import type { WorkspaceKind } from "./workspace.js";
import {
  ANALYSIS_TOOLS,
  AUTO_TOOLS,
  COMMON_TOOLS,
  BACKUP_FREQUENCIES,
  CHAPTER_SNAPSHOT_MIN_INTERVAL_MS,
  CHARACTER_PRIORITIES,
  CHARACTER_PRIORITY_LABELS,
  CONFLICT_LEVELS,
  DEDUCTION_TOOLS,
  ANNOTATION_TOOLS,
  DEFAULT_BACKUP_FREQUENCY_MINUTES,
  DEFAULT_HALF_LIFE,
  DEFAULT_WORKSPACE_KIND,
  ENTITY_TYPES,
  ENTITY_TYPE_LABELS,
  EXECUTOR_TOOLS,
  HOOK_ANALYSIS_TOOLS,
  HOOK_CATEGORIES,
  HOOK_RELATION_TYPES,
  HOOK_STATUSES,
  isToolScopeRegistered,
  MAX_BACKUP_NAME_LENGTH,
  MAX_BACKUPS_PER_PROJECT,
  MAX_FEEDBACK_DIMENSIONS,
  MAX_PRACTICE_BRIEF_CHARS,
  MAX_PRACTICE_DRAFT_CHARS,
  MAX_PRACTICE_EXCERPT_LABEL_CHARS,
  MAX_PRACTICE_SAMPLE_CHARS,
  MAX_PRACTICE_STYLE_PACK_CHARS,
  MAX_PRACTICE_TOPIC_CHARS,
  MAX_SNAPSHOTS_PER_DOCUMENT,
  OUTLINE_NODE_TYPE_LABELS,
  PAYOFF_TIMING,
  PORT_RANGES,
  PRACTICE_TOOLS,
  PROPOSAL_TOOLS,
  QUERY_TOOLS,
  RELATION_TYPES,
  RELATION_TYPE_META,
  REMOVED_CHARACTER_FIELDS,
  SET_ONLY_FIELDS,
  IMMUTABLE_FIELDS,
  SNAPSHOT_BUDGET_MULTIPLIER,
  SNAPSHOT_DAILY_BUCKETS,
  SNAPSHOT_DAILY_BUCKET_MS,
  SNAPSHOT_RECENT_KEEP,
  SNAPSHOT_WEEKLY_BUCKETS,
  SNAPSHOT_WEEKLY_BUCKET_MS,
  TOOL_NAMES,
  TOOL_DETAILS_TO_CLIENT,
  TOOL_PERMISSION,
  TOOL_SCOPES,
  WORKSPACE_DIRS,
  WORKSPACE_KINDS,
  WORKSPACE_TOOL_SCOPES,
  resolveWorkspaceKind,
} from "./index.js";

describe("实体 / 关系常量", () => {
  it("ENTITY_TYPES 为 7 种实体类型（含 event 时间轴事件；timepoint G2 时间标签点；reference 参考资料），且与 types 的 EntityType 一致", () => {
    expect(ENTITY_TYPES).toEqual(["character", "setting", "location", "hook", "event", "timepoint", "reference"]);
    expectTypeOf<(typeof ENTITY_TYPES)[number]>().toEqualTypeOf<EntityType>();
  });

  it("ENTITY_TYPE_LABELS 覆盖全部实体类型（names/resolve 用；character 口径 = 人物）", () => {
    expect(Object.keys(ENTITY_TYPE_LABELS).sort()).toEqual([...ENTITY_TYPES].sort());
    expect(ENTITY_TYPE_LABELS.character).toBe("人物");
    expect(ENTITY_TYPE_LABELS.reference).toBe("参考资料");
    expect(ENTITY_TYPE_LABELS.timepoint).toBe("时间点");
  });

  it("OUTLINE_NODE_TYPE_LABELS 覆盖卷/章/场景（names/resolve 用）", () => {
    expect(OUTLINE_NODE_TYPE_LABELS).toEqual({ volume: "卷", chapter: "章", scene: "场景" });
  });

  it("RELATION_TYPES 含全部 17 个预定义关系类型", () => {
    expect(RELATION_TYPES).toEqual([
      "belongs_to",
      "owns",
      "masters",
      "ally",
      "rival",
      "mentor",
      "family",
      "kills",
      "appears_in",
      "occurs_at",
      "plot_edge",
      "plants",
      "advances",
      "resolves",
      "depends_on",
      "involves",
      "occurs_in",
    ]);
    expect(RELATION_TYPES).toHaveLength(17);
  });

  it("分类常量：伏笔三关系", () => {
    expect(HOOK_RELATION_TYPES).toEqual(["plants", "advances", "resolves"]);
  });

  it("RELATION_TYPE_META 覆盖全部预定义类型：label 非空、group 合法、对称集合恰为 ally/rival/family", () => {
    const groups = new Set(["character", "structure", "anchor", "hook", "mount", "canvas"]);
    expect(Object.keys(RELATION_TYPE_META).sort()).toEqual([...RELATION_TYPES].sort());
    for (const t of RELATION_TYPES) {
      expect(RELATION_TYPE_META[t].label.trim().length).toBeGreaterThan(0);
      expect(groups.has(RELATION_TYPE_META[t].group)).toBe(true);
    }
 // 抽样核对实际口径（避免只断言结构）
    expect(RELATION_TYPE_META.ally.label).toBe("盟友");
    expect(RELATION_TYPE_META.occurs_at).toMatchObject({ label: "发生于", group: "mount" });
    expect(RELATION_TYPE_META.plot_edge).toMatchObject({ label: "剧情连线", group: "canvas" });
 // 对称集合 = symmetric 派生（单一来源；tools/client 消费方同此口径）
    expect(RELATION_TYPES.filter((t) => RELATION_TYPE_META[t].symmetric === true)).toEqual([
      "ally",
      "rival",
      "family",
    ]);
  });
});

describe("角色优先级常量（2026-09）", () => {
  it("CHARACTER_PRIORITIES 四档有序（主角 → 龙套）；标签映射一一对应且与顺序同口径", () => {
 // 顺序即排序 rank（db 的 CASE 与 UI 下拉同源）；单一定义见 `docs/db/10-db-novel.md`「人物 data 分层」
    expect(CHARACTER_PRIORITIES).toEqual(["protagonist", "major", "minor", "extra"]);
    expect(Object.keys(CHARACTER_PRIORITY_LABELS).sort()).toEqual([...CHARACTER_PRIORITIES].sort());
    expect(CHARACTER_PRIORITIES.map((k) => CHARACTER_PRIORITY_LABELS[k])).toEqual([
      "主角",
      "主要配角",
      "配角",
      "龙套",
    ]);
  });
});

describe("大纲节点常量（麦基字段集）", () => {
  it("CONFLICT_LEVELS 为麦基冲突三层次（inner/personal/extra_personal）", () => {
    expect(CONFLICT_LEVELS).toEqual(["inner", "personal", "extra_personal"]);
    expect(CONFLICT_LEVELS).toHaveLength(3);
  });
});

describe("伏笔常量", () => {
  it("HOOK_STATUSES 4 个状态（planted → progressing → resolved / abandoned）", () => {
    expect(HOOK_STATUSES).toEqual(["planted", "progressing", "resolved", "abandoned"]);
    expect(HOOK_STATUSES).toHaveLength(4);
  });

  it("PAYOFF_TIMING 5 种节奏", () => {
    expect(PAYOFF_TIMING).toEqual(["immediate", "near_term", "mid_arc", "slow_burn", "endgame"]);
    expect(PAYOFF_TIMING).toHaveLength(5);
  });

  it("Delta 字段约束常量（卡片 5.5）：单一定义——client 下拉与 tools 写入守卫共消费", () => {
 // 事实字段（只能用 op=set）：`docs/design/10-data-model.md` §4
    expect(SET_ONLY_FIELDS).toEqual({ hook: ["status"] });
 // character 已移除字段（schema 已删，写入只会留脏键）：`docs/db/10-db-novel.md`「人物 data 分层」
    expect(REMOVED_CHARACTER_FIELDS).toEqual(["status", "abilities"]);
  });

  it("不可变字段白名单（卡片 5.6）：character 为 role/description/priority——单一定义供 client 与 tools 消费", () => {
 // `docs/db/10-db-novel.md`「人物 data 分层」/`docs/design/10-data-model.md` §14 不变式 1
 //（client：字段下拉排除 + 基础信息区字段集；tools：`proposal/delta` 提案层守卫）
 // priority（2026-09）：作者视角档位分类，不随阅读进度变化 → 同归不可变层
    expect(IMMUTABLE_FIELDS).toEqual({ character: ["role", "description", "priority"] });
 // 与「已移除字段」互斥：同一字段不得同时是不可变与已移除（否则消费方语义互诉）
    expect(IMMUTABLE_FIELDS.character.filter((f) => REMOVED_CHARACTER_FIELDS.includes(f))).toEqual([]);
  });

  it("DEFAULT_HALF_LIFE 缺省映射与 一致（单位：章）", () => {
    expect(DEFAULT_HALF_LIFE).toEqual({
      immediate: 3,
      near_term: 8,
      mid_arc: 15,
      slow_burn: 25,
      endgame: 40,
    });
  });

  it("HOOK_CATEGORIES 为前端建议值", () => {
    expect(HOOK_CATEGORIES).toEqual([
      "mystery",
      "relationship",
      "item",
      "character_growth",
      "world_building",
    ]);
  });
});

describe("工具常量", () => {
  it("TOOL_PERMISSION 两级权限：自动 / 提案确认", () => {
    expect(TOOL_PERMISSION).toEqual({ AUTO: "auto", PROPOSAL: "proposal" });
  });

  it("查询类 13 个", () => {
    expect(QUERY_TOOLS).toEqual([
      "get_entity",
      "search_entities",
      "search_references", //
      "query_relationships",
      "get_outline",
      "get_outline_path",
      "search_outline", // 大纲结构化检索（关键词 / 状态 / 标签 / 卷）
      "get_deduction_marks", // 推演边界标记（剧情推演）
      "get_chapter_text", // 章正文只读（卡 12.9）
      "search_manuscript", // 正文检索（跨章 LIKE，回命中章 + 片段）
      "compute_state",
      "get_delta_history",
      "get_entity_summary",
    ]);
    expect(QUERY_TOOLS).toHaveLength(13);
  });

  it("分析类 5 个", () => {
    expect(ANALYSIS_TOOLS).toEqual([
      "analyze_consistency",
      "detect_conflicts",
      "trace_plot_paths",
      "find_orphan_elements",
      "suggest_connections",
    ]);
    expect(ANALYSIS_TOOLS).toHaveLength(5);
  });

  it("伏笔分析 5 个", () => {
    expect(HOOK_ANALYSIS_TOOLS).toEqual([
      "analyze_hook_health",
      "trace_hook_lifecycle",
      "suggest_hook_payoff",
      "find_hook_opportunities",
      "detect_hook_conflicts",
    ]);
    expect(HOOK_ANALYSIS_TOOLS).toHaveLength(5);
  });

  it("提案类 17 个", () => {
    expect(PROPOSAL_TOOLS).toEqual([
      "propose_create_entity",
      "propose_update_entity",
      "propose_delete_entity",
      "propose_add_relation",
      "propose_remove_relation",
      "propose_add_delta",
      "propose_outline_node",
      "propose_move_node",
      "propose_delete_node",
      "propose_update_outline_node",
      "propose_create_hook",
      "propose_update_hook",
      "propose_advance_hook",
      "propose_resolve_hook",
      "propose_abandon_hook",
      "propose_reorder_timepoints",
      "propose_create_reference",
    ]);
    expect(PROPOSAL_TOOLS).toHaveLength(17);
  });

  it("执行类 13 个", () => {
    expect(EXECUTOR_TOOLS).toEqual([
      "create_entity",
      "update_entity",
      "delete_entity",
      "add_relation",
      "remove_relation",
      "add_delta",
      "create_outline_node",
      "move_node",
      "delete_node",
      "advance_hook",
      "resolve_hook",
      "abandon_hook",
      "reorder_timepoints",
    ]);
    expect(EXECUTOR_TOOLS).toHaveLength(13);
  });

  it("练习工具 7 个（仅 practice 工作区注册；四个只读 + 三个写 AI 产出）", () => {
    expect(PRACTICE_TOOLS).toEqual([
      "get_practice_sample",
      "get_practice_draft",
      "get_free_draft",
      "get_style_notes",
      "submit_style_feedback",
      "submit_free_feedback",
      "submit_practice_topic",
    ]);
    expect(PRACTICE_TOOLS).toHaveLength(7);
  });

  it("TOOL_DETAILS_TO_CLIENT 只列「details 随帧下发」的提交类工具（非提案例外；名字都在 TOOL_NAMES 里）", () => {
    expect(TOOL_DETAILS_TO_CLIENT).toEqual([
      "submit_style_feedback",
      "submit_free_feedback",
      "submit_practice_topic",
      "submit_deduction_round",
      "submit_annotations",
    ]);
    // 提案工具的 details 另行由 PROPOSAL_TOOLS 表达（投影层取并集）：两份清单不重叠
    expect(TOOL_DETAILS_TO_CLIENT.filter((name) => (PROPOSAL_TOOLS as readonly string[]).includes(name))).toEqual(
      [],
    );
    expect(TOOL_DETAILS_TO_CLIENT.every((name) => (TOOL_NAMES as readonly string[]).includes(name))).toBe(true);
  });

  it("推演工具 1 个且不属于 AUTO_TOOLS（自动级 = 查询/分析，推演提交写自己的产出）", () => {
    expect(DEDUCTION_TOOLS).toEqual(["submit_deduction_round"]);
    expect(AUTO_TOOLS.filter((name) => (DEDUCTION_TOOLS as readonly string[]).includes(name))).toEqual([]);
  });

  it("批注工具 1 个、独立成组、不属于 AUTO_TOOLS（写自己的产出，不是只读查询）", () => {
    expect(ANNOTATION_TOOLS).toEqual(["submit_annotations"]);
    // 不并入 DEDUCTION_TOOLS：两组门控字段不同（推演会话 vs 审稿那一轮）
    expect(DEDUCTION_TOOLS.filter((name) => (ANNOTATION_TOOLS as readonly string[]).includes(name))).toEqual([]);
    expect(AUTO_TOOLS.filter((name) => (ANNOTATION_TOOLS as readonly string[]).includes(name))).toEqual([]);
  });

  it("分组无重叠且全量 64 个", () => {
    expect(AUTO_TOOLS).toHaveLength(23); // +get_chapter_text（卡 12.9）、get_deduction_marks（剧情推演）、search_outline / search_manuscript（千章导航）
    expect(COMMON_TOOLS).toEqual(["web_search", "fetch_content"]); // 通用工具：两种工作区都注册
    expect(TOOL_NAMES).toHaveLength(64); // 44 + 练习七个（四只读 + 三写 AI 产出，均自动）+ 推演一个 + 批注一个 + 通用两个 + 大纲文本更新提案 + 千章导航两个
 // 各分组互不重叠
    const all = [...QUERY_TOOLS, ...ANALYSIS_TOOLS, ...HOOK_ANALYSIS_TOOLS, ...COMMON_TOOLS, ...PRACTICE_TOOLS, ...DEDUCTION_TOOLS, ...ANNOTATION_TOOLS, ...PROPOSAL_TOOLS, ...EXECUTOR_TOOLS];
    expect(new Set(all).size).toBe(all.length);
 // 全量集合 = 各分组之和
    expect(new Set(TOOL_NAMES)).toEqual(new Set(all));
  });
});

describe("工作区类型常量（kind，2026-10）", () => {
  it("WORKSPACE_DIRS 为目录映射唯一定义处：novel → books、practice → practice", () => {
    expect(WORKSPACE_DIRS).toEqual({ novel: "books", practice: "practice" });
    expect(WORKSPACE_KINDS).toEqual(["novel", "practice"]);
    expect(DEFAULT_WORKSPACE_KIND).toBe("novel");
    expect(DEFAULT_WORKSPACE_KIND).toBe(WORKSPACE_KINDS[0]); // 缺省 = 目录表首键（同一份定义）
    expectTypeOf<WorkspaceKind>().toEqualTypeOf<"novel" | "practice">();
  });

  it("resolveWorkspaceKind 唯一兜底函数：合法值原样；缺值 / 非字符串 / 未知值 → novel", () => {
    expect(resolveWorkspaceKind("novel")).toBe("novel");
    expect(resolveWorkspaceKind("practice")).toBe("practice");
 // 三态兜底（旧文件缺 kind / 非法值）
    expect(resolveWorkspaceKind(undefined)).toBe("novel");
    expect(resolveWorkspaceKind(null)).toBe("novel");
    expect(resolveWorkspaceKind("x")).toBe("novel");
    expect(resolveWorkspaceKind(42)).toBe("novel");
    expect(resolveWorkspaceKind({ kind: "practice" })).toBe("novel");
    expect(resolveWorkspaceKind("__proto__")).toBe("novel"); // 原型链键不得被认作合法类型
  });
});

describe("工具 scope 与工作区映射（2026-10）", () => {
  it("TOOL_SCOPES 三值；WORKSPACE_TOOL_SCOPES 是「kind → 允许 scope」的唯一定义处", () => {
    expect(TOOL_SCOPES).toEqual(["novel", "practice", "common"]);
    expectTypeOf<ToolScope>().toEqualTypeOf<"novel" | "practice" | "common">();
    expect(WORKSPACE_TOOL_SCOPES).toEqual({ novel: ["novel", "common"], practice: ["practice", "common"] });
 // 覆盖全部工作区类型（新增 kind 而不定义 scope 集合 = 装配层取不到映射）
    expect(Object.keys(WORKSPACE_TOOL_SCOPES).sort()).toEqual([...WORKSPACE_KINDS].sort());
  });

  it("isToolScopeRegistered：专属 scope 仅本工作区；common 两边都注册；未知 kind 报错（不退化为全量）", () => {
    expect(isToolScopeRegistered("novel", "novel")).toBe(true);
    expect(isToolScopeRegistered("novel", "practice")).toBe(false);
    expect(isToolScopeRegistered("practice", "practice")).toBe(true);
    expect(isToolScopeRegistered("practice", "novel")).toBe(false);
    expect(isToolScopeRegistered("novel", "common")).toBe(true);
    expect(isToolScopeRegistered("practice", "common")).toBe(true);
    expect(() => isToolScopeRegistered("x" as WorkspaceKind, "novel")).toThrow(/未知工作区类型/);
  });
});

describe("文风练习上限常量（2026-10 改版）", () => {
  it("上限值与 docs/db/20-db-practice.md / docs/api/120-api-practice.md 同值（唯一定义处）", () => {
    expect(MAX_PRACTICE_EXCERPT_LABEL_CHARS).toBe(100);
    expect(MAX_PRACTICE_SAMPLE_CHARS).toBe(100000);
    expect(MAX_PRACTICE_DRAFT_CHARS).toBe(20000);
    expect(MAX_PRACTICE_TOPIC_CHARS).toBe(100);
    expect(MAX_PRACTICE_BRIEF_CHARS).toBe(500);
    expect(MAX_PRACTICE_STYLE_PACK_CHARS).toBe(100000);
    expect(MAX_FEEDBACK_DIMENSIONS).toBe(6);
  });
});

describe("章级历史快照常量（2026-11，2026-12 分桶）", () => {
  it("分桶与上限取值和文档 / AGENTS.md 一致（唯一定义处）", () => {
    expect(CHAPTER_SNAPSHOT_MIN_INTERVAL_MS).toBe(60_000);
    expect(SNAPSHOT_RECENT_KEEP).toBe(4);
    expect(SNAPSHOT_DAILY_BUCKET_MS).toBe(24 * 60 * 60 * 1000);
    expect(SNAPSHOT_DAILY_BUCKETS).toBe(7);
    expect(SNAPSHOT_WEEKLY_BUCKET_MS).toBe(7 * 24 * 60 * 60 * 1000);
    expect(SNAPSHOT_WEEKLY_BUCKETS).toBe(4);
    expect(MAX_SNAPSHOTS_PER_DOCUMENT).toBe(15);
    expect(SNAPSHOT_BUDGET_MULTIPLIER).toBe(15);
  });

  // 三段分桶之和 = 单章上限；预算倍数 = 单章上限。只改其中一项会被另一项静默压回，
  // 表现为「历史莫名很短」且不报错——这里把 AGENTS.md 的散文约束变成红绿信号。
  it("单章上限 = 三段之和，且预算倍数与上限同值", () => {
    expect(MAX_SNAPSHOTS_PER_DOCUMENT).toBe(
      SNAPSHOT_RECENT_KEEP + SNAPSHOT_DAILY_BUCKETS + SNAPSHOT_WEEKLY_BUCKETS,
    );
    expect(MAX_SNAPSHOTS_PER_DOCUMENT).toBe(SNAPSHOT_BUDGET_MULTIPLIER);
  });
});

describe("自动备份常量（B2.1）", () => {
  it("BACKUP_FREQUENCIES 为 [1, 5, 10, 15, 30, 60]", () => {
    expect(BACKUP_FREQUENCIES).toEqual([1, 5, 10, 15, 30, 60]);
    expect(BACKUP_FREQUENCIES).toHaveLength(6);
    expect(BACKUP_FREQUENCIES).toContain(DEFAULT_BACKUP_FREQUENCY_MINUTES);
  });

  it("缺省频率 = 10（新项目默认开启）", () => {
    expect(DEFAULT_BACKUP_FREQUENCY_MINUTES).toBe(10);
  });

  it("每项目保留最近 20 份（超出删除最旧，含覆盖前自动快照）", () => {
    expect(MAX_BACKUPS_PER_PROJECT).toBe(20);
  });

  it("手动备份自定义名称最大长度 = 30", () => {
    expect(MAX_BACKUP_NAME_LENGTH).toBe(30);
  });
});

describe("端口分段（PORT_RANGES）", () => {
  it("各形态窗口两两不相交（含端点；升序相邻不重叠）", () => {
    const windows = Object.values(PORT_RANGES)
      .map((range) => ({ start: range.base, end: range.base + range.attempts - 1 }))
      .sort((a, b) => a.start - b.start);
    for (let i = 1; i < windows.length; i++) {
      expect(windows[i]!.start).toBeGreaterThan(windows[i - 1]!.end);
    }
  });

  it("每段都落在合法端口区间（1-65535）", () => {
    for (const range of Object.values(PORT_RANGES)) {
      expect(Number.isInteger(range.base)).toBe(true);
      expect(range.base).toBeGreaterThanOrEqual(1);
      expect(range.attempts).toBeGreaterThanOrEqual(1);
      expect(range.base + range.attempts - 1).toBeLessThanOrEqual(65535);
    }
  });

  it("dev 段为严格单端口（attempts = 1，Vite proxy 固定指向它）", () => {
    expect(PORT_RANGES.dev.attempts).toBe(1);
  });
});
