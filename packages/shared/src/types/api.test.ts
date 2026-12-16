import { describe, expect, it } from "vitest";
import { CHARACTER_PRIORITIES } from "../constants/entity.js";
import { INLINE_SUGGESTION_BEFORE_CHARS } from "../constants/inline-suggestion.js";
import {
  MAX_PROJECT_LOGLINE_CHARS,
  MAX_PROJECT_PREMISE_CHARS,
  MAX_PROJECT_STORY_CONCEPT_CHARS,
} from "../constants/project.js";
import {
  ENTITY_DATA_SCHEMAS,
  ERROR_CODES,
  OUTLINE_NODE_DATA_SCHEMAS,
  PROJECT_EXPORT_FILE_NAMES,
  apiErrorSchema,
  characterDataSchema,
  chatSendReqSchema,
  chatSessionSummarySchema,
  deltaChangeSchema,
  deltaComputeReqSchema,
  deltaCreateReqSchema,
  entityCreateReqSchema,
  entityDeleteResSchema,
  entityDetailResSchema,
  entityListQuerySchema,
  entityListResSchema,
  entityMoveReqSchema,
  settingMoveReqSchema,
  entityMoveResSchema,
  entitySummarySchema,
  entityUpdateResSchema,
  errorCodeSchema,
  eventDataSchema,
  outlineCreateReqSchema,
  outlineGetQuerySchema,
  outlineNodeSchema,
  outlineTreeSchema,
  outlineUpdateReqSchema,
  projectBackupReqSchema,
  projectAgentsGetResSchema,
  projectAgentsPutReqSchema,
  projectAgentsPutResSchema,
  projectConfigSchema,
  projectConfigUpdateReqSchema,
  projectCreateReqSchema,
  projectImportResSchema,
  projectListResSchema,
  relationCreateReqSchema,
  relationQuerySchema,
  relationUpdateMetaReqSchema,
  settingsLlmGetResSchema,
  settingsLlmPutReqSchema,
  projectPromptsPutReqSchema,
  projectPromptsResSchema,
  promptsBuiltinSchema,
  practicePieceCreateReqSchema,
  practiceSampleCreateReqSchema,
  practiceSampleDetailResSchema,
  practiceDraftPutReqSchema,
  practiceStylePackPutReqSchema,
} from "./api.js";
import {
  MAX_PRACTICE_DRAFT_CHARS,
  MAX_PRACTICE_SAMPLE_CHARS,
  MAX_PRACTICE_STYLE_PACK_CHARS,
  MAX_PRACTICE_TOPIC_CHARS,
} from "../constants/practice.js";
import { MAX_PROMPT_OVERRIDE_CHARS, PROMPT_KEYS } from "../constants/prompt.js";

function validConfig() {
  return {
    id: "proj-1",
    name: "我的小说",
    language: "zh" as const,
    kind: "novel" as const,
    authorId: null as string | null,
    schemaVersion: 1,
    currentPosition: "sc-42",
    deductionNodes: [],
    backupFrequencyMinutes: 10,
    premise: "",
    storyConcept: "",
    logline: "",
    createdAt: "2026-08-01T10:00:00Z",
    updatedAt: "2026-08-01T10:00:00Z",
  };
}

describe("ErrorCode 完整性", () => {
  it("错误码自证：现行码 / 废弃码 / 补充码 / 版本码 / 未知码拒绝 / apiError 形状", () => {
    for (const code of [
      "VALIDATION_ERROR",
      "ENTITY_NOT_FOUND",
      "RELATION_EXISTS",
      "EVENT_ALREADY_MOUNTED",
      "RELATION_NOT_FOUND",
      "OUTLINE_NODE_NOT_FOUND",
      "OUTLINE_ANCESTOR_DELETED",
      "INVALID_PROJECT_PATH",
      "KIND_MISMATCH",
      "PRACTICE_NOT_FOUND",
      "PROPOSAL_STALE",
      "PROPOSAL_NOT_FOUND",
      "PROPOSAL_PROJECT_MISMATCH",
    ]) {
      expect(ERROR_CODES).toContain(code);
    }
    for (const code of [
      "DELTA_CONFLICT",
      "TOOL_RESULT_TOO_LARGE",
      "SESSION_NOT_FOUND",
      "SESSION_BUSY",
      "CHAT_BUSY",
      "BRANCH_TARGET_MISSING",
      "THINKING_NOT_FOUND",
      "DOCUMENT_STALE",
      "SNAPSHOT_NOT_FOUND",
      "SCHEMA_VERSION_MISMATCH",
      "PROJECT_VERSION_NEWER",
    ]) {
      expect(ERROR_CODES).toContain(code);
    }
    for (const code of ["KIND_MISMATCH", "PRACTICE_NOT_FOUND", "ENTITY_NOT_FOUND", "SCHEMA_VERSION_MISMATCH", "PROJECT_VERSION_NEWER"]) {
      expect(errorCodeSchema.parse(code)).toBe(code);
    }
    expect(errorCodeSchema.safeParse("UNKNOWN_CODE").success).toBe(false);
    expect(
      apiErrorSchema.parse({ success: false, error: { code: "VALIDATION_ERROR", message: "name is required", fields: ["name"] } }),
    ).toEqual({ success: false, error: { code: "VALIDATION_ERROR", message: "name is required", fields: ["name"] } });
  });
});

describe("project 端点", () => {
  it("projectConfigSchema：合法响应与字段边界（kind / authorId / language / currentPosition / backupFrequencyMinutes / deductionNodes）", () => {
    expect(projectConfigSchema.parse(validConfig()).currentPosition).toBe("sc-42");
    expect(projectConfigSchema.parse(validConfig()).kind).toBe("novel");
    expect(projectConfigSchema.parse({ ...validConfig(), kind: "practice" }).kind).toBe("practice");
    expect(projectConfigSchema.safeParse({ ...validConfig(), kind: "x" }).success).toBe(false);
    const withoutKind = { ...validConfig() } as Record<string, unknown>;
    delete withoutKind.kind;
    expect(projectConfigSchema.safeParse(withoutKind).success).toBe(false);
    expect(projectConfigSchema.parse(validConfig()).authorId).toBeNull();
    expect(projectConfigSchema.parse({ ...validConfig(), kind: "practice", authorId: "jiangnan" }).authorId).toBe("jiangnan");
    const withoutAuthor = { ...validConfig() } as Record<string, unknown>;
    delete withoutAuthor.authorId;
    expect(projectConfigSchema.safeParse(withoutAuthor).success).toBe(false);
    expect(projectConfigSchema.safeParse({ ...validConfig(), authorId: 42 }).success).toBe(false);
    expect(projectConfigSchema.safeParse({ ...validConfig(), language: "fr" }).success).toBe(false);
    expect(projectConfigSchema.parse({ ...validConfig(), currentPosition: null }).currentPosition).toBeNull();
    expect(projectConfigSchema.parse({ ...validConfig(), backupFrequencyMinutes: null }).backupFrequencyMinutes).toBeNull();
    expect(projectConfigSchema.parse(validConfig()).deductionNodes).toEqual([]);
    const withoutDeduction = { ...validConfig() } as Record<string, unknown>;
    delete withoutDeduction.deductionNodes;
    expect(projectConfigSchema.safeParse(withoutDeduction).success).toBe(false);
    expect(projectConfigSchema.safeParse({ ...validConfig(), deductionNodes: "ch-1" }).success).toBe(false);
    expect(projectConfigSchema.parse({ ...validConfig(), deductionNodes: ["ch-1", "ch-3"] }).deductionNodes).toEqual(["ch-1", "ch-3"]);
  });

  it("projectCreateReqSchema：config 可选、kind/author_id 可选限枚举、strict 拒绝未知键", () => {
    expect(projectCreateReqSchema.parse({ path: "/x" }).config).toBeUndefined();
    expect(projectCreateReqSchema.parse({ path: "/x", config: { name: "练习区", kind: "practice" } })).toEqual({
      path: "/x",
      config: { name: "练习区", kind: "practice" },
    });
    expect(projectCreateReqSchema.safeParse({ path: "/x", config: { kind: "x" } }).success).toBe(false);
    expect(projectCreateReqSchema.safeParse({ path: "/x", config: { kind: "novel", extra: 1 } }).success).toBe(false);
    expect(projectCreateReqSchema.parse({ path: "/x", config: { kind: "practice", author_id: "jiangnan" } }).config).toEqual({
      kind: "practice",
      author_id: "jiangnan",
    });
    expect(projectCreateReqSchema.parse({ path: "/x", config: { name: "x" } }).config?.author_id).toBeUndefined();
    expect(projectCreateReqSchema.safeParse({ path: "/x", config: { authorId: "jiangnan" } }).success).toBe(false);
    expect(projectCreateReqSchema.safeParse({ path: "/x", config: { author_id: 42 } }).success).toBe(false);
  });

  it("projectConfigUpdateReqSchema：strict 拒绝 kind/prompt/author_id，deduction_nodes/backup_frequency_minutes/story 字段边界", () => {
    for (const input of [
      { kind: "practice" },
      { name: "x", kind: "novel" },
      { prompt: "力量体系" },
      { name: "x", prompt: "力量体系" },
      { author_id: "jiangnan" },
      { deduction_nodes: "ch-1" },
      { deduction_nodes: ["ch-1", 2] },
      { backup_frequency_minutes: 0 },
      { backup_frequency_minutes: 7 },
      { backup_frequency_minutes: 5.5 },
      { backup_frequency_minutes: "10" },
      { backup_frequency_minutes: true },
    ]) {
      expect(projectConfigUpdateReqSchema.safeParse(input).success).toBe(false);
    }
    expect(projectConfigUpdateReqSchema.parse({ deduction_nodes: ["ch-3", "ch-1"] }).deduction_nodes).toEqual(["ch-3", "ch-1"]);
    expect(projectConfigUpdateReqSchema.parse({ deduction_nodes: [] }).deduction_nodes).toEqual([]);
    expect(projectConfigUpdateReqSchema.parse({ name: "x" }).deduction_nodes).toBeUndefined();
    for (const v of [1, 5, 10, 15, 30, 60]) {
      expect(projectConfigUpdateReqSchema.safeParse({ backup_frequency_minutes: v }).success).toBe(true);
    }
    expect(projectConfigUpdateReqSchema.parse({ backup_frequency_minutes: null }).backup_frequency_minutes).toBeNull();
    expect(projectConfigUpdateReqSchema.parse({ name: "x" }).backup_frequency_minutes).toBeUndefined();
    expect(projectConfigUpdateReqSchema.parse({ name: "x" }).story_concept).toBeUndefined();
    expect(projectConfigUpdateReqSchema.parse({ name: "x" }).logline).toBeUndefined();
    expect(projectConfigUpdateReqSchema.safeParse({ story_concept: "甲".repeat(MAX_PROJECT_STORY_CONCEPT_CHARS) }).success).toBe(true);
    expect(projectConfigUpdateReqSchema.safeParse({ story_concept: "甲".repeat(MAX_PROJECT_STORY_CONCEPT_CHARS + 1) }).success).toBe(false);
    expect(projectConfigUpdateReqSchema.safeParse({ logline: "甲".repeat(MAX_PROJECT_LOGLINE_CHARS) }).success).toBe(true);
    expect(projectConfigUpdateReqSchema.safeParse({ logline: "甲".repeat(MAX_PROJECT_LOGLINE_CHARS + 1) }).success).toBe(false);
    expect(MAX_PROJECT_LOGLINE_CHARS).toBeLessThan(MAX_PROJECT_PREMISE_CHARS);
    expect(projectConfigUpdateReqSchema.parse({ story_concept: "", logline: "" })).toEqual({ story_concept: "", logline: "" });
  });

  it("projectAgents schemas：GET/PUT 请求与响应合法、缺字段与非字符串拒绝、strict", () => {
    expect(projectAgentsGetResSchema.parse({ content: "力量体系：练气→筑基", exists: true, updatedAt: "2026-08-01T10:00:00Z" })).toEqual({
      content: "力量体系：练气→筑基",
      exists: true,
      updatedAt: "2026-08-01T10:00:00Z",
    });
    expect(projectAgentsGetResSchema.parse({ content: "", exists: false, updatedAt: null })).toEqual({
      content: "",
      exists: false,
      updatedAt: null,
    });
    expect(projectAgentsGetResSchema.safeParse({ content: "", exists: "yes", updatedAt: null }).success).toBe(false);
    expect(projectAgentsGetResSchema.safeParse({ content: "", exists: false }).success).toBe(false);
    expect(projectAgentsPutReqSchema.parse({ content: "新规则" }).content).toBe("新规则");
    expect(projectAgentsPutReqSchema.parse({ content: "" }).content).toBe("");
    for (const input of [{}, { content: 123 }, { content: "x", extra: 1 }]) {
      expect(projectAgentsPutReqSchema.safeParse(input).success).toBe(false);
    }
    expect(projectAgentsPutResSchema.parse({ saved: true, updatedAt: "2026-08-01T10:00:00Z" })).toEqual({
      saved: true,
      updatedAt: "2026-08-01T10:00:00Z",
    });
    expect(projectAgentsPutResSchema.safeParse({ saved: false, updatedAt: "x" }).success).toBe(false);
    expect(projectAgentsPutResSchema.safeParse({ saved: true }).success).toBe(false);
  });

  it("projectBackupReqSchema：仅形状校验（名称规则权威判定在 sanitizeBackupName，schema 不重复判长）", () => {
    expect(projectBackupReqSchema.safeParse({}).success).toBe(true);
    expect(projectBackupReqSchema.parse({}).name).toBeUndefined();
    for (const name of ["定稿", "a".repeat(100), "a".repeat(30) + ".zip", "  "]) {
      expect(projectBackupReqSchema.safeParse({ name }).success).toBe(true);
    }
    for (const input of [{ name: 123 }, { name: null }, { name: true }, { name: "x", extra: 1 }]) {
      expect(projectBackupReqSchema.safeParse(input).success).toBe(false);
    }
  });

  it("projectListResSchema：合法响应与缺字段 / 类型不符拒绝（BASE 基座逐字段展开）", () => {
    const res = projectListResSchema.parse({
      rootPath: "/home/me/bookshelf",
      books: [
        {
          id: "proj-2",
          name: "第二本",
          path: "/home/me/bookshelf/books/第二本",
          kind: "novel",
          authorId: null,
          updatedAt: "2026-08-02T10:00:00Z",
        },
        {
          id: "proj-1",
          name: "第一本",
          path: "/home/me/bookshelf/books/第一本",
          kind: "novel",
          authorId: null,
          updatedAt: "2026-08-01T10:00:00Z",
        },
      ],
      unreadable: [],
    });
    expect(res.rootPath).toBe("/home/me/bookshelf");
    expect(res.books).toHaveLength(2);
    expect(res.books[0].name).toBe("第二本");
    expect(res.books[0].id).toBe("proj-2");
    expect(res.books[0].kind).toBe("novel");
    expect(res.books[0].authorId).toBeNull();
    expect(res.unreadable).toEqual([]);
    expect(projectListResSchema.parse({ rootPath: "/x", books: [], unreadable: [] }).books).toEqual([]);
    expect(
      projectListResSchema.parse({
        rootPath: "/x",
        books: [
          { id: "proj-p", name: "练习区", path: "/x/practice/练习区", kind: "practice", authorId: "jiangnan", updatedAt: "2026-08-01T10:00:00Z" },
        ],
        unreadable: [],
      }).books[0],
    ).toMatchObject({ kind: "practice", authorId: "jiangnan" });
    expect(
      projectListResSchema.parse({
        rootPath: "/x",
        books: [],
        unreadable: [{ name: "坏书", path: "/x/books/坏书", reason: "bad json" }],
      }).unreadable[0],
    ).toEqual({ name: "坏书", path: "/x/books/坏书", reason: "bad json" });
    const BASE_BOOK = {
      id: "proj-1",
      name: "书",
      path: "/x/books/书",
      kind: "novel",
      authorId: null,
      updatedAt: "2026-08-01T10:00:00Z",
    };
    const BASE_LIST = { rootPath: "/x", books: [BASE_BOOK], unreadable: [] };
    const bookWithout = (key: string, patch: Record<string, unknown> = {}) => {
      const book: Record<string, unknown> = { ...BASE_BOOK, ...patch };
      delete book[key];
      return book;
    };
    const cases: [string, unknown][] = [
      ["练习区缺 authorId", { ...BASE_LIST, books: [bookWithout("authorId", { kind: "practice" })] }],
      ["缺 kind", { ...BASE_LIST, books: [bookWithout("kind")] }],
      ["kind 未知", { ...BASE_LIST, books: [{ ...BASE_BOOK, kind: "x" }] }],
      ["缺 updatedAt", { ...BASE_LIST, books: [bookWithout("updatedAt")] }],
      ["缺 id", { ...BASE_LIST, books: [bookWithout("id")] }],
      ["id 非字符串", { ...BASE_LIST, books: [{ ...BASE_BOOK, id: 1 }] }],
      ["unreadable 缺 reason", { ...BASE_LIST, unreadable: [{ name: "坏书", path: "/x/books/坏书" }] }],
      ["缺 unreadable", { rootPath: "/x", books: [] }],
      ["rootPath 非字符串", { ...BASE_LIST, rootPath: 1 }],
    ];
    for (const [label, input] of cases) {
      expect(projectListResSchema.safeParse(input).success, label).toBe(false);
    }
  });
});

describe("entity 端点", () => {
  it("entityCreateReqSchema：合法请求（data 宽松 record）、name 必填与上限、strict 拒绝 camelCase 顶层键", () => {
    const req = entityCreateReqSchema.parse({
      name: "张三",
      data: { role: "主角", custom_fields: { expected_payoff: "揭示身世" } },
    });
    expect(req.data).toEqual({ role: "主角", custom_fields: { expected_payoff: "揭示身世" } });
    for (const input of [{ data: {} }, { name: "a".repeat(101) }, { name: "" }, { name: "张三", createdAt: "x" }]) {
      expect(entityCreateReqSchema.safeParse(input).success).toBe(false);
    }
  });

  it("entityListQuerySchema：offset 默认 0、limit 上限 200 / 超限拒绝、sort 档位（含 priority）与未知档位拒绝", () => {
    expect(entityListQuerySchema.parse({}).offset).toBe(0);
    expect(entityListQuerySchema.parse({ limit: 200 }).limit).toBe(200);
    expect(entityListQuerySchema.safeParse({ limit: 201 }).success).toBe(false);
    expect(entityListQuerySchema.parse({ sort: "priority" }).sort).toBe("priority");
    for (const s of ["name", "created_at", "updated_at"] as const) {
      expect(entityListQuerySchema.parse({ sort: s }).sort).toBe(s);
    }
    expect(entityListQuerySchema.safeParse({ sort: "relevance" }).success).toBe(false);
  });

  it("entity 响应 schema 形状：EntitySummary / 详情 / 列表 / 删除 / 更新", () => {
    expect(
      entitySummarySchema.parse({
        id: "char-1",
        type: "character",
        name: "张三",
        summary: { role: "主角", status: "alive" },
        createdAt: "2026-08-01T10:00:00Z",
        updatedAt: "2026-08-01T10:00:00Z",
      }).summary.role,
    ).toBe("主角");
    const detail = entityDetailResSchema.parse({
      id: "char-1",
      type: "character",
      name: "张三",
      data: { role: "主角" },
      relations: [
        {
          id: "rel-1",
          sourceType: "character",
          sourceId: "char-1",
          sourceName: "张三",
          targetType: "character",
          targetId: "char-2",
          targetName: "李四",
          relationType: "ally",
          createdAt: "2026-08-01T10:00:00Z",
        },
      ],
      deltaCount: 3,
      createdAt: "2026-08-01T10:00:00Z",
      updatedAt: "2026-08-01T10:00:00Z",
    });
    expect(detail.relations).toHaveLength(1);
    expect(detail.deltaCount).toBe(3);
    expect(detail.relations[0]).toMatchObject({ sourceId: "char-1", targetId: "char-2", relationType: "ally" });
    const list = entityListResSchema.parse({
      items: [
        { id: "char-1", type: "character", name: "张三", summary: {}, createdAt: "2026-08-01T10:00:00Z", updatedAt: "2026-08-01T10:00:00Z" },
      ],
      total: 1,
      offset: 0,
      limit: 50,
    });
    expect(list.total).toBe(1);
    expect(list.items[0].name).toBe("张三");
    expect(entityDeleteResSchema.parse({ deleted: true, cascaded: { relations: 2, deltas: 1 } }).cascaded).toEqual({
      relations: 2,
      deltas: 1,
    });
    expect(entityUpdateResSchema.parse({ id: "char-1", updated: true }).updated).toBe(true);
  });
});

describe("event 时间轴", () => {
  it("eventDataSchema：全字段 / 空对象 / 未知字段透传 / tags 非法拒绝；ENTITY_DATA_SCHEMAS 注册 event", () => {
    const parsed = eventDataSchema.parse({ description: "张三在藏经阁发现玉佩", tags: ["主线", "伏笔"] });
    expect(parsed).toEqual({ description: "张三在藏经阁发现玉佩", tags: ["主线", "伏笔"] });
    expect(eventDataSchema.parse({})).toEqual({});
    expect(eventDataSchema.safeParse({ tags: "主线" }).success).toBe(false);
    expect(eventDataSchema.safeParse({ tags: [1] }).success).toBe(false);
    expect(eventDataSchema.parse({ description: "x", custom_field: { a: 1 } })).toEqual({ description: "x", custom_field: { a: 1 } });
    expect(ENTITY_DATA_SCHEMAS.event).toBe(eventDataSchema);
  });

  it("characterDataSchema：新字段 / ability_panel 宽校验 / status 未声明 / priority 枚举与清除语义", () => {
    const parsed = characterDataSchema.parse({
      role: "主角",
      description: "青云门最小弟子，灵根被夺",
      alias: "阿九",
      gender: "男",
      age: 17,
      race: "人族",
      personality: ["坚韧", "孤僻"],
      motivation: "查明灵根被夺真相",
      ability_panel: [{ name: "火系", children: [{ name: "等级", value: 3 }, { name: "熟练度" }] }],
    });
    expect(parsed.alias).toBe("阿九");
    expect(parsed.race).toBe("人族");
    expect(parsed.ability_panel).toEqual([{ name: "火系", children: [{ name: "等级", value: 3 }, { name: "熟练度" }] }]);
    expect(characterDataSchema.safeParse({ personality: "坚韧" }).success).toBe(false);
    for (const ability_panel of [{ nope: 1 }, "脏", [{ name: 1 }, null, 3]]) {
      expect(characterDataSchema.safeParse({ ability_panel }).success).toBe(true);
    }
    expect(characterDataSchema.parse({ ability_panel: {} }).ability_panel).toEqual({});
    expect(Object.keys(characterDataSchema.shape)).not.toContain("status");
    expect(Object.keys(characterDataSchema.shape)).not.toContain("abilities");
    expect(Object.keys(characterDataSchema.shape)).toContain("ability_panel");
    expect(characterDataSchema.parse({ role: "主角", status: "活跃" })).toEqual({ role: "主角", status: "活跃" });
    for (const priority of CHARACTER_PRIORITIES) {
      expect(characterDataSchema.parse({ priority }).priority).toBe(priority);
    }
    expect(characterDataSchema.parse({ priority: null }).priority).toBeNull();
    expect(characterDataSchema.parse({}).priority).toBeUndefined();
    for (const priority of ["", "主角色", "主角"]) {
      expect(characterDataSchema.safeParse({ priority }).success).toBe(false);
    }
  });

  it("entityMoveReqSchema / settingMoveReqSchema / entityMoveResSchema：必填与非负整数边界、strict 拒绝未知键", () => {
    expect(entityMoveReqSchema.parse({ order: 3 }).order).toBe(3);
    for (const input of [{ order: -1 }, { order: 1.5 }, {}, { order: 3, parent_id: "root" }]) {
      expect(entityMoveReqSchema.safeParse(input).success).toBe(false);
    }
    expect(settingMoveReqSchema.parse({ parent_id: null }).parent_id).toBeNull();
    expect(settingMoveReqSchema.parse({ parent_id: "set-1", order: 3 }).order).toBe(3);
    for (const input of [{ parent_id: 1 }, { order: -1 }, { parent_id: null, order: 1.5 }, { parent_id: null, extra: 1 }]) {
      expect(settingMoveReqSchema.safeParse(input).success).toBe(false);
    }
    expect(entityMoveResSchema.parse({ moved: true })).toEqual({ moved: true });
    expect(entityMoveResSchema.safeParse({ moved: false }).success).toBe(false);
  });
});

describe("relation 端点", () => {
  it("relation 查询 / 创建 / 更新元数据：depth 枚举与 coerce、relation_type 自由字符串与语法错误文案、metadata strict", () => {
    expect(relationQuerySchema.safeParse({ depth: 4 }).success).toBe(false);
    expect(relationQuerySchema.parse({ depth: "2" }).depth).toBe(2);
    expect(relationQuerySchema.safeParse({}).success).toBe(false);
    const valid = {
      source_type: "character",
      source_id: "char-1",
      target_type: "outline_node",
      target_id: "sc-5",
      relation_type: "appears_in",
    };
    expect(relationCreateReqSchema.parse(valid).relation_type).toBe("appears_in");
    expect(relationCreateReqSchema.parse({ ...valid, relation_type: " 宿敌 " }).relation_type).toBe("宿敌");
    const empty = relationCreateReqSchema.safeParse({ ...valid, relation_type: "  " });
    expect(empty.success).toBe(false);
    expect(empty.error?.issues[0]?.message).toBe("关系类型不能为空");
    const tooLong = relationCreateReqSchema.safeParse({ ...valid, relation_type: "宿".repeat(33) });
    expect(tooLong.success).toBe(false);
    expect(tooLong.error?.issues[0]?.message).toBe("关系类型不能超过 32 个字符");
    const control = relationCreateReqSchema.safeParse({ ...valid, relation_type: "宿\u0000敌" });
    expect(control.success).toBe(false);
    expect(control.error?.issues[0]?.message).toBe("关系类型不能包含控制字符");
    expect(relationUpdateMetaReqSchema.parse({ metadata: { label: "新标签" } }).metadata).toEqual({ label: "新标签" });
    expect(relationUpdateMetaReqSchema.parse({ metadata: {} }).metadata).toEqual({});
    expect(relationUpdateMetaReqSchema.safeParse({}).success).toBe(false);
    expect(relationUpdateMetaReqSchema.safeParse({ metadata: { label: "x" }, source_id: "sc-1" }).success).toBe(false);
  });
});

describe("delta 端点", () => {
  it("deltaChange op 枚举、deltaCreateReqSchema 非空 changes 与 node_id 必填、deltaComputeReqSchema at_node_id 必填", () => {
    expect(deltaChangeSchema.safeParse({ field: "a", op: "replace", to: 1 }).success).toBe(false);
    for (const op of ["set", "update", "add", "remove"] as const) {
      expect(deltaChangeSchema.parse({ field: "a", op }).op).toBe(op);
    }
    for (const input of [
      { node_id: "sc-1", target_type: "character", target_id: "char-1", changes: [], description: "x" },
      { target_type: "character", target_id: "char-1", changes: [{ field: "a", op: "set", to: 1 }], description: "x" },
      { nodeId: "sc-1", target_type: "character", target_id: "char-1", changes: [{ field: "a", op: "set", to: 1 }], description: "x" },
    ]) {
      expect(deltaCreateReqSchema.safeParse(input).success).toBe(false);
    }
    expect(deltaComputeReqSchema.safeParse({ target_type: "character", target_id: "char-1" }).success).toBe(false);
    expect(deltaComputeReqSchema.parse({ target_type: "character", target_id: "char-1", at_node_id: "sc-30" }).at_node_id).toBe("sc-30");
  });
});

describe("outline 端点", () => {
  it("outline 创建 / 更新 / 查询 schema：parent_id 与 title 边界、with_metadata 回归、data 宽松透传", () => {
    expect(outlineCreateReqSchema.safeParse({ type: "scene", title: "灵根测试" }).success).toBe(false);
    expect(outlineCreateReqSchema.safeParse({ type: "scene", title: "", parent_id: "ch-1" }).success).toBe(false);
    expect(outlineCreateReqSchema.safeParse({ type: "scene", title: "a".repeat(201), parent_id: "ch-1" }).success).toBe(false);
    expect(outlineCreateReqSchema.parse({ type: "scene", title: "灵根测试", parent_id: "ch-1", summary: "测试" }).parent_id).toBe("ch-1");
    expect(outlineGetQuerySchema.parse({ with_metadata: "false" }).with_metadata).toBe(false);
    expect(outlineGetQuerySchema.parse({ with_metadata: "true" }).with_metadata).toBe(true);
    expect(outlineGetQuerySchema.parse({}).with_metadata).toBeUndefined();
    expect(outlineGetQuerySchema.safeParse({ with_metadata: "yes" }).success).toBe(false);
    const req = outlineCreateReqSchema.parse({
      type: "scene",
      title: "灵根测试",
      parent_id: "ch-1",
      data: { goal: "确认灵根品质", conflict_levels: ["inner", "personal"] },
    });
    expect(req.data).toEqual({ goal: "确认灵根品质", conflict_levels: ["inner", "personal"] });
    expect(outlineUpdateReqSchema.parse({ data: { goal: "新目标" } }).data).toEqual({ goal: "新目标" });
    expect(outlineUpdateReqSchema.safeParse({ title: "x" }).success).toBe(true);
  });

  it("outline 节点与整树响应 schema：data 可选透传、三层递归 children", () => {
    const parsed = outlineNodeSchema.safeParse({
      id: "sc-1",
      type: "scene",
      title: "灵根测试失败",
      updatedAt: "2026-08-01T10:00:00Z",
      data: { goal: "确认灵根品质", value_from: "希望", value_to: "绝望" },
    });
    expect(parsed.success).toBe(true);
    expect((parsed.data as { data?: Record<string, unknown> }).data).toEqual({
      goal: "确认灵根品质",
      value_from: "希望",
      value_to: "绝望",
    });
    const tree = outlineTreeSchema.parse({
      id: "root",
      type: "root",
      schemaVersion: 1,
      children: [
        {
          id: "vol-1",
          type: "volume",
          title: "第一卷",
          updatedAt: "2026-08-01T10:00:00Z",
          children: [
            {
              id: "ch-1",
              type: "chapter",
              title: "第一章",
              updatedAt: "2026-08-01T10:00:00Z",
              children: [{ id: "sc-1", type: "scene", title: "灵根测试失败", updatedAt: "2026-08-01T10:00:00Z" }],
            },
          ],
        },
      ],
    });
    expect(tree).toMatchObject({
      id: "root",
      schemaVersion: 1,
      children: [
        { id: "vol-1", type: "volume", children: [{ id: "ch-1", type: "chapter", children: [{ id: "sc-1", type: "scene", title: "灵根测试失败" }] }] },
      ],
    });
  });
});

describe("OUTLINE_NODE_DATA_SCHEMAS", () => {
  it("scene：麦基字段集全字段通过，conflict_levels 非法枚举 / goal 与 value_from/value_to 超 200 拒绝", () => {
    expect(
      OUTLINE_NODE_DATA_SCHEMAS.scene.parse({
        goal: "确认灵根品质",
        conflict_levels: ["inner", "personal", "extra_personal"],
        value_from: "希望",
        value_to: "绝望",
      }),
    ).toEqual({
      goal: "确认灵根品质",
      conflict_levels: ["inner", "personal", "extra_personal"],
      value_from: "希望",
      value_to: "绝望",
    });
    expect(OUTLINE_NODE_DATA_SCHEMAS.scene.safeParse({ conflict_levels: ["social"] }).success).toBe(false);
    expect(OUTLINE_NODE_DATA_SCHEMAS.scene.safeParse({ goal: "a".repeat(1001) }).success).toBe(false);
    expect(OUTLINE_NODE_DATA_SCHEMAS.scene.safeParse({ value_from: "a".repeat(201) }).success).toBe(false);
    expect(OUTLINE_NODE_DATA_SCHEMAS.scene.safeParse({ value_to: "a".repeat(201) }).success).toBe(false);
    expect(OUTLINE_NODE_DATA_SCHEMAS.scene.parse({ value_to: "a".repeat(200) }).value_to).toHaveLength(200);
  });

  it("chapter / volume：reversal 与引用字段边界、climax/inciting 类型、status/function/tension 枚举", () => {
    expect(OUTLINE_NODE_DATA_SCHEMAS.chapter.parse({ reversal: "张三决定叛出师门", climax_scene: "sc-5" })).toEqual({
      reversal: "张三决定叛出师门",
      climax_scene: "sc-5",
    });
    expect(OUTLINE_NODE_DATA_SCHEMAS.chapter.safeParse({ reversal: "a".repeat(1001) }).success).toBe(false);
    expect(OUTLINE_NODE_DATA_SCHEMAS.chapter.safeParse({ climax_scene: "sc-999" }).success).toBe(true);
    expect(OUTLINE_NODE_DATA_SCHEMAS.chapter.safeParse({ climax_scene: 42 }).success).toBe(false);
    expect(OUTLINE_NODE_DATA_SCHEMAS.volume.parse({ climax_scene: "sc-12", inciting_scene: "sc-3" })).toEqual({
      climax_scene: "sc-12",
      inciting_scene: "sc-3",
    });
    expect(OUTLINE_NODE_DATA_SCHEMAS.volume.safeParse({ inciting_scene: 7 }).success).toBe(false);
    expect(OUTLINE_NODE_DATA_SCHEMAS.chapter.parse({ status: "final", function: "turn", tension: "high" })).toEqual({
      status: "final",
      function: "turn",
      tension: "high",
    });
    for (const input of [{ status: "published" }, { function: "climax" }, { tension: "extreme" }]) {
      expect(OUTLINE_NODE_DATA_SCHEMAS.chapter.safeParse(input).success).toBe(false);
    }
  });

  it("宽松语义与 ENTITY_DATA_SCHEMAS 一致：scene / chapter 未知字段保留透传", () => {
    expect(OUTLINE_NODE_DATA_SCHEMAS.scene.parse({ goal: "x", custom_field: { a: 1 } })).toEqual({ goal: "x", custom_field: { a: 1 } });
    expect(OUTLINE_NODE_DATA_SCHEMAS.chapter.parse({ status: "revision", custom_field: "x" })).toEqual({
      status: "revision",
      custom_field: "x",
    });
  });

  it("tags：章 / 场景同 schema——≤5 个、单值 trim 后 1–24 字", () => {
    expect(OUTLINE_NODE_DATA_SCHEMAS.chapter.parse({ tags: [" 复仇线 ", "感情线"] })).toEqual({ tags: ["复仇线", "感情线"] });
    expect(OUTLINE_NODE_DATA_SCHEMAS.scene.parse({ tags: ["复仇线"] })).toEqual({ tags: ["复仇线"] });
    const five = ["a", "b", "c", "d", "e"];
    expect(OUTLINE_NODE_DATA_SCHEMAS.chapter.safeParse({ tags: five }).success).toBe(true);
    expect(OUTLINE_NODE_DATA_SCHEMAS.chapter.safeParse({ tags: [...five, "f"] }).success).toBe(false);
    expect(OUTLINE_NODE_DATA_SCHEMAS.scene.safeParse({ tags: [...five, "f"] }).success).toBe(false);
    expect(OUTLINE_NODE_DATA_SCHEMAS.chapter.safeParse({ tags: ["a".repeat(24)] }).success).toBe(true);
    for (const tags of [["a".repeat(25)], ["   "], [1]]) {
      expect(OUTLINE_NODE_DATA_SCHEMAS.chapter.safeParse({ tags }).success).toBe(false);
    }
  });
});

describe("chat 端点", () => {
  it("chatSessionSummarySchema：name 可选——有名字时回传，缺省省略，非字符串拒绝", () => {
    const base = {
      id: "sess-1",
      lastMessage: "帮我梳理第三章的冲突",
      messageCount: 3,
      createdAt: "2026-08-01T10:00:00Z",
      updatedAt: "2026-08-01T11:00:00Z",
    };
    expect(chatSessionSummarySchema.safeParse(base).success).toBe(true);
    expect(chatSessionSummarySchema.parse({ ...base, name: "《测试书》写作笔记" }).name).toBe("《测试书》写作笔记");
    expect(chatSessionSummarySchema.safeParse({ ...base, name: 42 }).success).toBe(false);
  });

  it("POST /chat：message 必填、session_id/context 可选、branch_from 互斥与合法性", () => {
    expect(chatSendReqSchema.safeParse({}).success).toBe(false);
    expect(
      chatSendReqSchema.parse({
        message: "张三在第30章战力如何",
        session_id: "sess_1",
        context: { focus_entity_type: "character", focus_entity_id: "char-1", focus_node_id: "sc-30" },
      }).message,
    ).toBe("张三在第30章战力如何");
    const base = { message: "继续", session_id: "sess_1", branch_from: "entry-1" };
    expect(chatSendReqSchema.parse(base).branch_from).toBe("entry-1");
    expect(chatSendReqSchema.safeParse({ message: "继续", branch_from: "entry-1" }).success).toBe(false);
    expect(chatSendReqSchema.safeParse({ ...base, message: "   " }).success).toBe(false);
    expect(chatSendReqSchema.safeParse({ ...base, branch_from: "" }).success).toBe(false);
    expect(chatSendReqSchema.safeParse({ ...base, branch: "edit" }).success).toBe(false);
    expect(chatSendReqSchema.safeParse({ ...base, context: { completion: { chapter_id: "ch-1", before_cursor: "" } } }).success).toBe(false);
    expect(chatSendReqSchema.safeParse({ ...base, context: { focus_node_id: "ch-1" } }).success).toBe(true);
  });

  it("POST /chat：context 的 focus_deduction / completion / deduction_prep / practice_sample_id 边界与观察文本剥离", () => {
    expect(chatSendReqSchema.parse({ message: "推演一下", context: { focus_deduction: true } }).context?.focus_deduction).toBe(true);
    expect(chatSendReqSchema.parse({ message: "推演一下" }).context?.focus_deduction).toBeUndefined();
    expect(chatSendReqSchema.safeParse({ message: "x", context: { focus_deduction: "yes" } }).success).toBe(false);
    expect(chatSendReqSchema.safeParse({ message: "x", context: { focus_deduction: ["ch-1"] } }).success).toBe(false);
    const base = { message: "接着写", context: { completion: { chapter_id: "ch-1", before_cursor: "他推开门" } } };
    expect(chatSendReqSchema.parse(base).context?.completion?.before_cursor).toBe("他推开门");
    expect(
      chatSendReqSchema.parse({ message: "接着写", context: { completion: { chapter_id: "ch-1", before_cursor: "" } } }).context?.completion
        ?.before_cursor,
    ).toBe("");
    expect(
      chatSendReqSchema.safeParse({
        message: "x",
        context: { completion: { chapter_id: "ch-1", before_cursor: "字".repeat(INLINE_SUGGESTION_BEFORE_CHARS + 1) } },
      }).success,
    ).toBe(false);
    expect(chatSendReqSchema.safeParse({ message: "x", context: { completion: { chapter_id: "", before_cursor: "a" } } }).success).toBe(false);
    expect(chatSendReqSchema.safeParse({ message: "x", context: { completion: { chapter_id: "ch-1", before_cursor: "a", extra: 1 } } }).success).toBe(
      false,
    );
    expect(chatSendReqSchema.parse({ message: "先聊聊开篇", context: { deduction_prep: true } }).context?.deduction_prep).toBe(true);
    expect(chatSendReqSchema.parse({ message: "先聊聊开篇" }).context?.deduction_prep).toBeUndefined();
    expect(chatSendReqSchema.safeParse({ message: "x", context: { deduction_prep: "yes" } }).success).toBe(false);
    expect(chatSendReqSchema.parse({ message: "请点评我的仿写稿", context: { practice_sample_id: "ps-1" } }).context?.practice_sample_id).toBe(
      "ps-1",
    );
    expect(chatSendReqSchema.parse({ message: "请点评我的仿写稿" }).context?.practice_sample_id).toBeUndefined();
    expect(chatSendReqSchema.safeParse({ message: "x", context: { practice_sample_id: 1 } }).success).toBe(false);
    const stripped = chatSendReqSchema.parse({
      message: "x",
      context: { practice_sample_id: "ps-1", observation: "客户端自造观察" },
    });
    expect(stripped.context).toEqual({ practice_sample_id: "ps-1" });
    expect(JSON.stringify(stripped)).not.toContain("客户端自造观察");
    expect(chatSendReqSchema.safeParse({ message: "x", practice_sample_id: "ps-1" }).success).toBe(false);
  });
});

describe("导出/导入", () => {
  it("导出 zip 三文件名常量与数据文件原名一致（import 侧按此固定名校验）", () => {
    expect(PROJECT_EXPORT_FILE_NAMES).toEqual(["project.json", "outline.json", "data.db"]);
  });

  it("import 响应 { imported: true, id, path, name, mode } parse（mode 分流字段必填）", () => {
    expect(
      projectImportResSchema.parse({ imported: true, id: "proj-1", path: "/books/我的小说", name: "我的小说", mode: "new" }),
    ).toEqual({ imported: true, id: "proj-1", path: "/books/我的小说", name: "我的小说", mode: "new" });
    expect(projectImportResSchema.parse({ imported: true, id: "proj-1", path: "/books/我的小说", name: "我的小说", mode: "restored" }).mode).toBe(
      "restored",
    );
    for (const input of [
      { imported: true, id: "proj-1", path: "/x", name: "x", mode: "overwrite" },
      { imported: false, id: "proj-1", path: "/x", name: "x", mode: "new" },
      { imported: true, id: "proj-1", path: "/x", name: "x" },
      { imported: true, id: "proj-1" },
    ]) {
      expect(projectImportResSchema.safeParse(input).success).toBe(false);
    }
  });
});

describe("settings/llm 端点 schema（pi provider 目录契约）", () => {
  it("GET / PUT：provider/model 可空串、authSource 可选、api_key 单家凭据形状、strict 拒绝旧形状", () => {
    const parsed = settingsLlmGetResSchema.parse({
      provider: "",
      model: "",
      thinkingLevel: "medium",
      providers: [
        {
          id: "deepseek",
          displayName: "DeepSeek",
          authConfigured: false,
          models: [{ id: "deepseek-v4-flash", provider: "deepseek", displayName: "DeepSeek V4 Flash", contextWindow: 64000, maxTokens: 8192, reasoning: false }],
        },
      ],
    });
    expect(parsed.provider).toBe("");
    expect(parsed.providers[0].authConfigured).toBe(false);
    expect(parsed.providers[0].authSource).toBeUndefined();
    const withAuth = settingsLlmGetResSchema.parse({
      provider: "opencode-go",
      model: "qwen3.7-max",
      thinkingLevel: "high",
      providers: [{ id: "opencode-go", displayName: "OpenCode Go", authConfigured: true, authSource: "stored", models: [] }],
    });
    expect(withAuth.providers[0].authSource).toBe("stored");
    expect(settingsLlmPutReqSchema.parse({ provider: "deepseek", model: "deepseek-v4-flash" })).toEqual({
      provider: "deepseek",
      model: "deepseek-v4-flash",
    });
    expect(settingsLlmPutReqSchema.parse({ api_key: { provider: "deepseek", key: "" } })).toEqual({
      api_key: { provider: "deepseek", key: "" },
    });
    expect(settingsLlmPutReqSchema.parse({})).toEqual({});
    for (const input of [
      { api_keys: { deepseek: "sk-x" } },
      { api_key: "sk-x" },
      { api_key: { provider: "deepseek" } },
      { thinking_level: "bogus" },
      { model: 42 },
    ]) {
      expect(settingsLlmPutReqSchema.safeParse(input).success).toBe(false);
    }
  });
});

describe("practice 端点 schema（docs/api/120-api-practice.md；2026-10 改版）", () => {
  it("practice 请求 schema：共有上限常量（上限 / 上限+1）、样本新建 strict、写稿草稿边界", () => {
    const text = "d".repeat(MAX_PRACTICE_SAMPLE_CHARS);
    expect(practiceSampleCreateReqSchema.safeParse({ text }).success).toBe(true);
    expect(practiceSampleCreateReqSchema.safeParse({ text: text + "d" }).success).toBe(false);
    const pack = "d".repeat(MAX_PRACTICE_STYLE_PACK_CHARS);
    expect(practiceStylePackPutReqSchema.safeParse({ content: pack }).success).toBe(true);
    expect(practiceStylePackPutReqSchema.safeParse({ content: pack + "d" }).success).toBe(false);
    expect(practiceSampleCreateReqSchema.safeParse({ text: "范文" }).success).toBe(true);
    expect(practiceSampleCreateReqSchema.parse({ work_id: null, text: "范文" }).work_id).toBeNull();
    expect(practiceSampleCreateReqSchema.parse({ work_id: "shoujie", excerpt_label: "节选", text: "范文" })).toEqual({
      work_id: "shoujie",
      excerpt_label: "节选",
      text: "范文",
    });
    expect(practiceSampleCreateReqSchema.safeParse({ workId: "shoujie", text: "范文" }).success).toBe(false);
    expect(practiceSampleCreateReqSchema.safeParse({ source_kind: "paste", text: "范文" }).success).toBe(false);
    expect(practiceDraftPutReqSchema.safeParse({ draft: "" }).success).toBe(true);
    expect(practiceDraftPutReqSchema.safeParse({ draft: "稿", extra: 1 }).success).toBe(false);
    expect(practiceDraftPutReqSchema.safeParse({ draft: "d".repeat(MAX_PRACTICE_DRAFT_CHARS + 1) }).success).toBe(false);
  });

  it("practice 文本 trim 非空与 topic_source user/ai 约束、错误路径", () => {
    expect(practiceSampleCreateReqSchema.safeParse({ text: "   " }).success).toBe(false);
    expect(practiceSampleCreateReqSchema.safeParse({ text: "\n\t " }).success).toBe(false);
    expect(practiceSampleCreateReqSchema.parse({ text: "  明海出家已经四年了。  " })).toEqual({ text: "明海出家已经四年了。" });
    expect(practiceSampleCreateReqSchema.parse({ excerpt_label: " 节选 ", text: "范文" }).excerpt_label).toBe("节选");
    expect(practicePieceCreateReqSchema.parse({ topic_source: "user", topic: "雨夜", brief: " 三百字 " }).brief).toBe("三百字");
    expect(practiceStylePackPutReqSchema.safeParse({ content: "  " }).success).toBe(false);
    expect(practicePieceCreateReqSchema.safeParse({ topic_source: "user", topic: "雨夜" }).success).toBe(true);
    expect(practicePieceCreateReqSchema.safeParse({ topic_source: "user" }).success).toBe(false);
    expect(practicePieceCreateReqSchema.safeParse({ topic_source: "user", topic: "   " }).success).toBe(false);
    const tooLong = practicePieceCreateReqSchema.safeParse({ topic_source: "user", topic: "d".repeat(MAX_PRACTICE_TOPIC_CHARS + 1) });
    expect(tooLong.success).toBe(false);
    if (!tooLong.success) expect(tooLong.error.issues[0]?.path).toEqual(["topic"]);
    expect(practicePieceCreateReqSchema.safeParse({ topic_source: "ai" }).success).toBe(true);
    expect(practicePieceCreateReqSchema.safeParse({ topic_source: "ai", topic: "" }).success).toBe(true);
    expect(practicePieceCreateReqSchema.safeParse({ topic_source: "ai", topic: "AI 出的题" }).success).toBe(false);
    expect(practicePieceCreateReqSchema.safeParse({ topic_source: "ai", topic: "   " }).success).toBe(true);
    expect(practicePieceCreateReqSchema.safeParse({ topic_source: "x" }).success).toBe(false);
    expect(practicePieceCreateReqSchema.safeParse({ topic_source: "user", topic: "题", extra: 1 }).success).toBe(false);
  });

  it("响应 schema 与文档字段形状一致（详情含范文全文 + 稿 + 卡体；卡内层 snake_case）", () => {
    const T = "2026-10-01T10:00:00Z";
    const detail = practiceSampleDetailResSchema.parse({
      id: "ps-1",
      workId: null,
      excerptLabel: "",
      text: "明海出家已经四年了。",
      draft: "",
      feedback: {
        dimensions: [
          {
            name: "句长节奏",
            sample_trait: "短句",
            draft_trait: "长句",
            sample_quotes: ["明海出家已经四年了。"],
            draft_quotes: [],
            advice: "切短",
          },
        ],
        summary: "总评",
      },
      createdAt: T,
      updatedAt: T,
    });
    expect(detail.feedback?.dimensions[0].sample_trait).toBe("短句");
    expect(detail.workId).toBeNull();
  });
});

describe("提示词覆盖 schema（GET/PUT /project/prompts，契约见 20-context.md §1.1）", () => {
  const builtin = { novel: "小说提示词", practice: "练习提示词", deduction: "推演提示词", completion: "补全提示词" };
  const keys = ["novel", "deduction", "completion"];

  it("键集与 PROMPT_KEYS 同源、响应三态与 keys、请求整份写入边界", () => {
    expect(Object.keys(promptsBuiltinSchema.shape).sort()).toEqual([...PROMPT_KEYS].sort());
    expect(Object.keys(projectPromptsPutReqSchema.shape.prompts.shape).sort()).toEqual([...PROMPT_KEYS].sort());
    expect(projectPromptsResSchema.shape.maxChars).toBeDefined();
    expect(
      projectPromptsResSchema.safeParse({
        enabled: true,
        fileStatus: "missing",
        maxChars: MAX_PROMPT_OVERRIDE_CHARS,
        keys,
        builtin,
        prompts: {},
      }).success,
    ).toBe(true);
    const invalid = projectPromptsResSchema.safeParse({
      enabled: true,
      fileStatus: "invalid",
      error: "第 1 行解析失败",
      maxChars: MAX_PROMPT_OVERRIDE_CHARS,
      keys: ["practice"],
      builtin,
      prompts: { practical: "拼错" },
    });
    expect(invalid.success).toBe(true);
    const base = { enabled: true, fileStatus: "ok", maxChars: MAX_PROMPT_OVERRIDE_CHARS, keys, builtin, prompts: {} };
    for (const input of [
      { ...base, fileStatus: "broken" },
      { ...base, builtin: { novel: "只有一份" } },
      { ...base, keys: ["novel", "nope"] },
    ]) {
      expect(projectPromptsResSchema.safeParse(input).success).toBe(false);
    }
    expect(projectPromptsPutReqSchema.safeParse({ enabled: false, prompts: {} }).success).toBe(true);
    expect(projectPromptsPutReqSchema.safeParse({ enabled: true, prompts: { novel: "a".repeat(MAX_PROMPT_OVERRIDE_CHARS) } }).success).toBe(true);
    for (const input of [
      { enabled: true, prompts: { novel: "a".repeat(MAX_PROMPT_OVERRIDE_CHARS + 1) } },
      { enabled: true, prompts: { novel: "x", extra: "y" } },
      { enabled: "yes", prompts: {} },
    ]) {
      expect(projectPromptsPutReqSchema.safeParse(input).success).toBe(false);
    }
  });
});
