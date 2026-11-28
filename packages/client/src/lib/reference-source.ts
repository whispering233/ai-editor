// 来源卡「存为参考资料」的纯逻辑（DESIGN.md `chat-source-cards`「动作：存为参考资料」）。
// 分两层：① `referenceDraftFromCard` = 新建载荷投影（纯函数）；② `saveReferenceFromCard` = 落库流程
// （查重 / 确认 / 创建 / toast / 数据变更信号全部依赖注入 ⇒ 组件只接真实实现，流程本身可单测）。
// 语义固定：一次点击 = 一次判重读 + 一次写入；**不跳转、无预览弹窗、不加常驻「已存」态**。
import {
  DEFAULT_REFERENCE_TYPE,
  MAX_ENTITY_NAME_CHARS,
  normalizeSourceUrl,
  plainTextToParagraphBlocks,
  truncate,
} from "@whispering233/ai-editor-shared";

/** 卡片上落库需要的字段（结构兼容 `SourceCardView`——lib 不反向依赖组件） */
export interface SourceCardSource {
  url: string;
  title: string;
  summary?: string;
}

/**
 * 参考资料新建载荷：`data.content` = 块数组 JSON 字符串（REST 只收这个形态，**不是** md→块），
 * 无摘要则整个 `content` 键缺席（空串会被服务端 400）。
 */
export interface ReferenceSourceDraft {
  name: string;
  data: { type: typeof DEFAULT_REFERENCE_TYPE; url: string; content?: string };
}

/** 卡片 → 新建载荷：名称按 shared `truncate` 截到 `MAX_ENTITY_NAME_CHARS`（总长含省略号不超上限） */
export function referenceDraftFromCard(card: SourceCardSource): ReferenceSourceDraft {
  const summary = card.summary === undefined ? "" : card.summary.trim();
  return {
    name: truncate(card.title, MAX_ENTITY_NAME_CHARS),
    data: {
      type: DEFAULT_REFERENCE_TYPE,
      url: card.url,
      ...(summary === ""
        ? {}
        : { content: JSON.stringify(plainTextToParagraphBlocks(summary)) }),
    },
  };
}

/** 落库流程的外部依赖（组件注入真实实现，测试注入桩） */
export interface SaveReferenceDeps {
  /** 判重：**只在来源归一后非空时**才被调用（端点把空串归一为「不过滤」⇒ 拿空串去问会误报「已存在」） */
  findExisting: (sourceUrl: string) => Promise<boolean>;
  /** 二次确认（仅命中时问）；`true` = 仍要新建 */
  confirm: (options: { title: string; description: string }) => Promise<boolean>;
  /** 写入（`createEntity("reference", …)`）；抛错 = 失败 */
  create: (draft: ReferenceSourceDraft) => Promise<unknown>;
  /** 反馈：成功一条、失败一条（不静默） */
  toast: (text: string, kind?: "success" | "error") => void;
  /** 数据变更信号（成功后中栏页面重拉） */
  notifyDataChanged: () => void;
}

const SAVE_FAILED = "保存失败，请重试";

/** 错误 → 展示文案（服务端 / 网络错误的 message 已可读，非 Error 兜底一句） */
function messageOf(error: unknown): string {
  return error instanceof Error && error.message !== "" ? error.message : SAVE_FAILED;
}

/**
 * 一次点击的完整流程：归一后非空才判重 → 命中先确认（确认 = 仍新建 / 取消 = 收工，不写入）
 * → 写入 → 成功 toast「已存为参考资料《名称》」+ 数据变更信号。
 * 任一步骤抛错（含判重读失败）只 toast 错误文案：不写库、不发信号，用户可原地再点一次。
 */
export async function saveReferenceFromCard(
  card: SourceCardSource,
  deps: SaveReferenceDeps,
): Promise<void> {
  try {
    const sourceUrl = normalizeSourceUrl(card.url);
    if (sourceUrl !== "" && (await deps.findExisting(sourceUrl))) {
      const stillCreate = await deps.confirm({
        title: "该来源已存在",
        description: "已有参考资料使用同一来源。同一来源可以存多条摘录，仍要新建一条吗？",
      });
      if (!stillCreate) return;
    }
    const draft = referenceDraftFromCard(card);
    await deps.create(draft);
    deps.toast(`已存为参考资料《${draft.name}》`);
    deps.notifyDataChanged();
  } catch (error) {
    deps.toast(messageOf(error), "error");
  }
}