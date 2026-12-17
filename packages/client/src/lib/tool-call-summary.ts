import { REFERENCE_EXCERPT_PREVIEW_CHARS, truncate } from "@whispering233/ai-editor-shared";
import type { ResolvedNames } from "./api";

interface FieldDisplaySpec {
  label: string;
  id?: boolean;
}

interface ToolDisplaySpec {
  lead: string;
  fields: Record<string, FieldDisplaySpec>;
  render?: (args: Record<string, unknown>, names: ResolvedNames | null | undefined) => string[];
}

const TOOL_DISPLAY_SPECS: Record<string, ToolDisplaySpec> = {
  get_entity: {
    lead: "查询实体",
    fields: { id: { label: "实体", id: true }, type: { label: "类型" } },
  },
  search_entities: {
    lead: "搜索实体",
    fields: { type: { label: "类型" }, query: { label: "关键词" } },
  },
  query_relationships: {
    lead: "查询关系",
    fields: {
      source_id: { label: "源", id: true },
      target_id: { label: "目标", id: true },
      relation_type: { label: "关系类型" },
      depth: { label: "深度" },
    },
  },
  get_outline: { lead: "读取大纲", fields: {} },
  get_outline_path: { lead: "读取节点路径", fields: { node_id: { label: "节点", id: true } } },
  search_outline: {
    lead: "检索大纲",
    fields: {
      query: { label: "关键词" },
      status: { label: "状态" },
      tags: { label: "标签" },
      volume_id: { label: "卷", id: true },
    },
  },
  get_chapter_text: { lead: "读取章正文", fields: {}, render: summarizeChapterText },
  search_manuscript: { lead: "搜索正文", fields: { query: { label: "关键词" } } },
  compute_state: {
    lead: "计算状态",
    fields: { target_id: { label: "目标", id: true }, at_node_id: { label: "锚定节点", id: true } },
  },
  get_delta_history: { lead: "查询变更历史", fields: { target_id: { label: "目标", id: true } } },
  get_entity_summary: { lead: "读取实体统计", fields: { type: { label: "类型" } } },
  search_references: {
    lead: "搜索参考资料",
    fields: { query: { label: "关键词" }, type: { label: "分类" }, tags: { label: "标签" } },
  },
  analyze_consistency: { lead: "一致性分析", fields: { entity_id: { label: "实体", id: true } } },
  detect_conflicts: { lead: "跨实体矛盾检测", fields: {} },
  trace_plot_paths: {
    lead: "剧情路径推演",
    fields: { from_node_id: { label: "起点", id: true }, to_node_id: { label: "终点", id: true } },
  },
  find_orphan_elements: { lead: "孤立元素诊断", fields: {} },
  suggest_connections: { lead: "关系发现", fields: { entity_id: { label: "实体", id: true } } },
  analyze_hook_health: { lead: "伏笔健康分析", fields: {} },
  trace_hook_lifecycle: {
    lead: "伏笔生命周期追踪",
    fields: { hook_id: { label: "伏笔", id: true } },
  },
  suggest_hook_payoff: { lead: "伏笔回收建议", fields: { hook_id: { label: "伏笔", id: true } } },
  find_hook_opportunities: {
    lead: "伏笔埋设机会",
    fields: { outline_node_id: { label: "节点", id: true } },
  },
  detect_hook_conflicts: { lead: "伏笔矛盾检测", fields: {} },
  propose_create_entity: {
    lead: "新建实体",
    fields: { name: { label: "名称" }, type: { label: "类型" }, data: { label: "字段" } },
  },
  propose_update_entity: {
    lead: "更新实体",
    fields: { entity_id: { label: "实体", id: true }, patches: { label: "变更字段" } },
  },
  propose_delete_entity: { lead: "删除实体", fields: { entity_id: { label: "实体", id: true } } },
  propose_add_relation: {
    lead: "新增关系",
    fields: {
      source: { label: "源", id: true },
      target: { label: "目标", id: true },
      type: { label: "关系类型" },
    },
  },
  propose_remove_relation: { lead: "移除关系", fields: {} },
  propose_add_delta: {
    lead: "追加变更",
    fields: { target: { label: "目标", id: true }, changes: { label: "变更条数" } },
  },
  propose_outline_node: {
    lead: "新建大纲节点",
    fields: {
      title: { label: "标题" },
      type: { label: "层级" },
      parent_id: { label: "上级", id: true },
    },
  },
  propose_move_node: {
    lead: "移动大纲节点",
    fields: {
      node_id: { label: "节点", id: true },
      parent_id: { label: "上级", id: true },
      order: { label: "位置" },
    },
  },
  propose_delete_node: { lead: "删除大纲节点", fields: { node_id: { label: "节点", id: true } } },
  propose_update_outline_node: {
    lead: "更新大纲节点",
    fields: { node_id: { label: "节点", id: true }, patches: { label: "变更字段" } },
  },
  propose_create_hook: {
    lead: "新建伏笔",
    fields: { name: { label: "名称" }, plant_at_node_id: { label: "埋设节点", id: true } },
  },
  propose_update_hook: {
    lead: "更新伏笔",
    fields: { hook_id: { label: "伏笔", id: true }, patches: { label: "变更字段" } },
  },
  propose_advance_hook: {
    lead: "推进伏笔",
    fields: { hook_id: { label: "伏笔", id: true }, node_id: { label: "节点", id: true } },
  },
  propose_resolve_hook: {
    lead: "回收伏笔",
    fields: { hook_id: { label: "伏笔", id: true }, node_id: { label: "节点", id: true } },
  },
  propose_abandon_hook: { lead: "废弃伏笔", fields: { hook_id: { label: "伏笔", id: true } } },
  propose_reorder_timepoints: { lead: "重排时间点", fields: {} },
  propose_create_reference: {
    lead: "新建参考资料",
    fields: {},
    render: summarizeCreateReference,
  },
};

export function formatValue(v: unknown): string {
  if (typeof v === "string") return v;
  if (Array.isArray(v)) {
    if (v.length > 0 && typeof v[0] === "object" && v[0] !== null) return `${v.length} 项`;
    return v.map((x) => String(x)).join("、");
  }
  if (typeof v === "object" && v !== null) return Object.keys(v).join("、");
  return String(v);
}

function renderField(
  spec: FieldDisplaySpec,
  value: unknown,
  names: ResolvedNames | null | undefined,
): string | null {
  if (value === undefined || value === null) return null;
  if (spec.id === true) {
    if (typeof value !== "string") return null;
    const resolved = names?.[value];
    return resolved === null || resolved === undefined ? null : `${spec.label}「${resolved.name}」`;
  }
  const text = formatValue(value);
  return text === "" ? null : `${spec.label}：${text}`;
}

function summarizeChapterText(
  args: Record<string, unknown>,
  names: ResolvedNames | null | undefined,
): string[] {
  const id = args.node_id;
  const resolved = typeof id === "string" ? names?.[id] : undefined;
  const head =
    resolved === null || resolved === undefined ? "读取章正文" : `读取章正文：章「${resolved.name}」`;
  const offset = typeof args.offset === "number" && args.offset > 0 ? args.offset : null;
  const maxChars = typeof args.max_chars === "number" ? args.max_chars : null;
  const range =
    offset !== null
      ? `从第 ${offset} 字起${maxChars === null ? "" : `，读 ${maxChars} 字`}`
      : maxChars === null
        ? null
        : `前 ${maxChars} 字`;
  return [range === null ? head : `${head}（${range}）`];
}

function summarizeCreateReference(args: Record<string, unknown>): string[] {
  const rawData = args.data;
  const data = (typeof rawData === "object" && rawData !== null ? rawData : {}) as Record<string, unknown>;
  const pickText = (key: string): string | null => {
    const value = data[key] ?? args[key];
    return typeof value === "string" && value !== "" ? value : null;
  };
  const pickTags = (key: string): string[] | null => {
    const value = data[key] ?? args[key];
    if (!Array.isArray(value)) return null;
    const tags = value.filter((tag): tag is string => typeof tag === "string" && tag !== "");
    return tags.length > 0 ? tags : null;
  };
  const title = pickText("name");
  const lines = [title === null ? "新建参考资料" : `新建参考资料：${title}`];
  const type = pickText("type");
  if (type !== null) lines.push(`分类：${type}`);
  const url = pickText("url");
  if (url !== null) lines.push(`来源：${url}`);
  const tags = pickTags("tags");
  if (tags !== null) lines.push(`标签：${tags.join("、")}`);
  const content = pickText("content");
  if (content !== null) {
    const firstLine = content.split(/\r?\n/)[0];
    if (firstLine !== "") lines.push(`摘录：${truncate(firstLine, REFERENCE_EXCERPT_PREVIEW_CHARS)}`);
  }
  return lines;
}

export function summarizeToolCall(
  tool: string,
  args: Record<string, unknown> | null | undefined,
  names: ResolvedNames | null | undefined,
): string[] | null {
  const spec = TOOL_DISPLAY_SPECS[tool];
  if (spec === undefined) return null;
  if (typeof args !== "object" || args === null) return [spec.lead];
  if (spec.render !== undefined) return spec.render(args, names);
  const rows: Array<{ isId: boolean; text: string }> = [];
  for (const [key, value] of Object.entries(args)) {
    const field = spec.fields[key];
    if (field === undefined) continue;
    const rendered = renderField(field, value, names);
    if (rendered === null) continue;
    rows.push({ isId: field.id === true, text: rendered });
  }
  if (rows.length === 0) return [spec.lead];
  const primary = rows.find((r) => r.isId) ?? rows[0];
  const rest = rows.filter((r) => r !== primary);
  return [`${spec.lead}：${primary.text}`, ...rest.map((r) => r.text)];
}

export function collectIdCandidates(args: unknown): string[] {
  if (typeof args !== "object" || args === null) return [];
  const out: string[] = [];
  for (const value of Object.values(args as Record<string, unknown>)) {
    for (const item of Array.isArray(value) ? value : [value]) {
      if (typeof item === "string") out.push(item);
    }
  }
  return out;
}

function resolveChangeName(
  change: { id?: unknown; name?: unknown },
  names: ResolvedNames | null | undefined,
): string | undefined {
  if (typeof change.name === "string" && change.name !== "") return change.name;
  const resolved = typeof change.id === "string" ? names?.[change.id] : undefined;
  return resolved === null || resolved === undefined ? undefined : resolved.name;
}

function summarizeChangeLine(
  change: { id?: unknown; order?: unknown; name?: unknown },
  names: ResolvedNames | null | undefined,
): string {
  const name = resolveChangeName(change, names);
  return name === undefined ? "调整位置" : `「${name}」→ 位置 ${String(change.order ?? "")}`;
}

export function summarizePreview(
  type: string,
  preview: unknown,
  names: ResolvedNames | null | undefined,
): string[] | null {
  if (preview === undefined || preview === null) return null;
  if (typeof preview === "string") return [preview];
  if (typeof preview !== "object") return null;
  const obj = preview as Record<string, unknown>;
  const lines: string[] = [];
  if (typeof obj.summary === "string" && obj.summary !== "") lines.push(obj.summary);
  if (Array.isArray(obj.changes)) {
    for (const c of obj.changes) {
      if (typeof c === "string") {
        lines.push(c);
      } else if (typeof c === "object" && c !== null) {
        lines.push(summarizeChangeLine(c as { id?: unknown; order?: unknown; name?: unknown }, names));
      }
    }
  }
  if (typeof obj.args === "object" && obj.args !== null) {
    const sub = summarizeToolCall(type, obj.args as Record<string, unknown>, names);
    if (sub !== null) lines.push(...sub);
  }
  for (const [k, v] of Object.entries(obj)) {
    if (k === "summary" || k === "changes" || k === "args" || k === "type") continue;
    if (v === undefined || v === null) continue;
    lines.push(`${k}：${formatValue(v)}`);
  }
  return lines.length > 0 ? lines : null;
}
