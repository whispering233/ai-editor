// 实体详情页辅助纯函数与配置（S3.6）
import { CHARACTER_PRIORITIES, CHARACTER_PRIORITY_LABELS, RELATION_TYPE_META } from "@whispering233/ai-editor-shared";
import type { EntityType, RelationType } from "@whispering233/ai-editor-shared";
import { HOOK_STATUS_LABEL, HOOK_TIMING_LABEL } from "./entity-list";

/** 字段控件类型：text 单行 / textarea 多行 / number 数字 / tags 标签列表 / select 枚举下拉 /
 * toggle 开关 / outline-node 大纲节点选择器 */
export type DetailFieldControl =
  "text" | "textarea" | "number" | "tags" | "select" | "toggle" | "outline-node";

/** data 表单字段配置（字段出现与否由响应 data 决定——「未出现的字段不渲染」） */
export interface DetailFieldConfig {
  key: string;
  label: string;
  control: DetailFieldControl;
 /** select 用：可选值（受控枚举——hook status/payoff_timing） */
  options?: string[];
 /** select 用：枚举值 → 中文标签（缺省显示原值） */
  optionsLabels?: Record<string, string>;
}

/**
 * 该控件能否接 `Field` 的 `id`（= `htmlFor` 有落点）。**只有单一输入控件**可以：
 * `text` / `textarea` / `number` / `select` / `scene-select`。
 * 其余是复合形态，一个标签对应不到单个控件：`tags`（多行编辑器，一行一个 id 会产生重复 id）、
 * `checkbox-group`（多选）、`toggle`（开关）/ `outline-node`（节点选择器）——标签只作视觉分组。
 *
 * 放在这里而不是各页面：实体字段（`DetailFieldConfig`）与大纲字段（`NodeFieldConfig`）两套配置
 * 共用同一份判据，页面不得另写一套。
 */
export function isLabelableFieldControl(control: string): boolean {
  return (
    control === "text" ||
    control === "textarea" ||
    control === "number" ||
    control === "select" ||
    control === "scene-select"
  );
}

/**
 * 字段控件的 DOM id（`<前缀>-<字段键>`）；不可关联的控件 → `null`（调用点原样交给 `Field` 的 `id`，
 * 由 `Field` 自己决定写不写 `htmlFor`）。前缀由页面给（`character` / `entity` / `hook` / `outline`），
 * 只保证**同页唯一**——跨页不共存。
 */
export function fieldControlId(prefix: string, field: { key: string; control: string }): string | null {
  return isLabelableFieldControl(field.control) ? `${prefix}-${field.key}` : null;
}

/** 按类型的 data 字段配置（详情页表单渲染驱动；顺序 = 展示顺序） */
export function detailFieldsForType(type: EntityType): DetailFieldConfig[] {
  switch (type) {
    case "character":
      return [
        { key: "role", label: "角色定位", control: "text" },
 // 优先级（2026-09）：档位与中文标签**从 shared 常量派生一行不手抄**；未分级 = 值缺失（清除 = null）
        {
          key: "priority",
          label: "优先级",
          control: "select",
          options: [...CHARACTER_PRIORITIES],
          optionsLabels: CHARACTER_PRIORITY_LABELS,
        },
        { key: "description", label: "描述", control: "textarea" },
        { key: "alias", label: "假名", control: "text" },
        { key: "gender", label: "性别", control: "text" },
        { key: "age", label: "年龄", control: "number" },
        { key: "race", label: "种族", control: "text" },
        { key: "personality", label: "性格", control: "tags" },
        { key: "motivation", label: "动机", control: "textarea" },
 // 2026-09（卡片 2.1）：`abilities`（标签式能力）已由 `ability_panel`（能力面板）取代——
 // 标签编辑器不再渲染；面板编辑 UI 属批次 3.4。`status` 已字段级删除（非仅隐藏）
      ];
 /**
 * 设定基础信息（K2 修订，2026-08）：parent_id（层级 belongs_to）与 category
 * （废弃）不参与；`tags` = 分类标签（统一字段，快捷选择既有标签）、`rules` = 规则条款
 * （仅详情页编辑），见 
 */
    case "setting":
      return [
        { key: "description", label: "描述", control: "textarea" },
        { key: "tags", label: "标签", control: "tags" },
        { key: "rules", label: "规则", control: "tags" },
      ];
    case "location":
      return [
        { key: "type", label: "地点类型", control: "text" },
        { key: "parent_id", label: "上级地点", control: "text" },
        { key: "description", label: "描述", control: "textarea" },
      ];
    case "hook":
      return [
        {
          key: "status",
          label: "状态",
          control: "select",
          options: ["planted", "progressing", "resolved", "abandoned"],
          optionsLabels: HOOK_STATUS_LABEL,
        },
        { key: "category", label: "类别", control: "text" },
        { key: "expected_payoff", label: "预期回收", control: "textarea" },
        {
          key: "payoff_timing",
          label: "回收时机",
          control: "select",
          options: ["immediate", "near_term", "mid_arc", "slow_burn", "endgame"],
          optionsLabels: HOOK_TIMING_LABEL,
        },
        { key: "half_life", label: "半衰期（章数）", control: "number" },
        { key: "is_core", label: "主线伏笔", control: "toggle" },
        { key: "notes", label: "备注", control: "textarea" },
        { key: "expected_resolve_node_id", label: "预计回收节点", control: "outline-node" },
      ];
 // C1 类型补全（event 时间轴事件：data 字段 description/tags[]——time_label
 // 已随 G2 移除（时间标签 = 时间点挂载）；时间轴专属 UI 由 C2 实现，本分支为数据驱动表单的字段配置）
    case "event":
      return [
        { key: "description", label: "描述", control: "textarea" },
        { key: "tags", label: "标签", control: "tags" },
      ];
 // G2.3 类型补全（G2 时间标签点：data 空——时间标签文本 = name，仅名称可编辑，
 // 无 data 字段区；详情页表单按「未出现的字段不渲染」自然退化为纯名称表单）
    case "timepoint":
      return [];
  }
 // 注：reference 字段配置已随T3 移除——参考资料已有独立详情页（#/references/:id，
  // 编辑器形态），实体详情路由 #/entities/reference/:id 已重定向，此处无 reference 分支。
  // （含已过时的枚举项。）
  return [];
}

/** 关系类型 → 中文（预定义取 shared `RELATION_TYPE_META`；自定义/未知类型原样显示） */
export function relationTypeLabel(t: string): string {
  return RELATION_TYPE_META[t as RelationType]?.label ?? t;
}

/** 设定层级边：从紧邻 relations 中提取 belongs_to 且两端均为 setting 的行 */
export interface SettingHierarchyItem {
 /** 关系 id（改父时删除旧边用） */
  relationId: string;
 /** 父亲设定端点 */
  parentId: string;
  parentName?: string;
 /** 子设定端点 */
  childId: string;
  childName?: string;
}

/**
 * 设定层级分区：从 GET /entity 详情的 1 跳双向 relations 中过滤
 * belongs_to（setting→setting）边，按 selfId 归属分区：parent（target 端为本实体，至多取首条
 * ——产品语义一设定一父）与 children（source 端为本实体）。过滤结果供详情页「层级区块」使用，
 * 关联列表不再重复渲染这些边。
 */
export function settingHierarchyFromRelations(
  relations: Array<{
    id: string;
    sourceType: string;
    sourceId: string;
    sourceName?: string;
    targetType: string;
    targetId: string;
    targetName?: string;
    relationType: string;
  }>,
  selfId: string,
): { parent: SettingHierarchyItem | null; children: SettingHierarchyItem[] } {
  const edges = relations.filter(
    (r) =>
      r.relationType === "belongs_to" && r.sourceType === "setting" && r.targetType === "setting",
  );
  const children: SettingHierarchyItem[] = [];
  let parent: SettingHierarchyItem | null = null;
  for (const r of edges) {
    const item: SettingHierarchyItem = {
      relationId: r.id,
      parentId: r.targetId,
      parentName: r.targetName,
      childId: r.sourceId,
      childName: r.sourceName,
    };
    if (r.sourceId === selfId) {
 // self 是子端（child belongs_to parent）→ 另一端 target 是父，至多取首条（一设定一父）
      if (parent === null) parent = item;
    } else if (r.targetId === selfId) {
 // self 是父端（parent belongs_to 的 target）→ 另一端 source 是子
      children.push(item);
    }
  }
  return { parent, children };
}

/**
 * 表单 diff：相对原始 data 返回变更字段（PUT partial 浅合并——「未改字段不提交」）；
 * 无变更返回 null。值比较用 JSON 序列化（字段值均为 JSON 类型：字符串/数字/数组/对象/布尔/null）；
 * 空值统一规约为 null 比较（空串/空数组视为与缺失等价——避免无意义提交）。
 * **undefined 语义（oracle 修复）**：form 值为 undefined 的键直接跳过——数字控件清空（age/half_life）
 * 产生 undefined，提交 null 会被服务端 schema 拒绝（z.number），且「清空数字」无删除语义，
 * 跳过 = 保留服务端原值。null 则正常提交（expected_resolve_node_id 清空用 null，
 * 服务端 z.string.nullable 接受）。
 */
export function diffData(
  original: Record<string, unknown>,
  form: Record<string, unknown>,
): Record<string, unknown> | null {
  const changed: Record<string, unknown> = {};
  for (const key of new Set([...Object.keys(original), ...Object.keys(form)])) {
    const formVal = form[key];
    if (formVal === undefined) continue; // 清空数字等场景：跳过不提交（保留原值）
    const a = normalizeEmpty(original[key]);
    const b = normalizeEmpty(formVal);
    if (JSON.stringify(a) !== JSON.stringify(b)) {
      changed[key] = formVal;
    }
  }
  return Object.keys(changed).length > 0 ? changed : null;
}

/** 空值规约：undefined/null/空串/空数组 → null（diff 比较基准）；其余**原样返回**（恒等 + null） */
function normalizeEmpty<T>(v: T): T | null {
  if (v === undefined || v === null || v === "") return null;
  if (Array.isArray(v) && v.length === 0) return null;
  return v;
}
