import {
  DEFAULT_REFERENCE_TYPE,
  MAX_ENTITY_NAME_CHARS,
  normalizeSourceUrl,
  plainTextToParagraphBlocks,
  truncate,
} from "@whispering233/ai-editor-shared";

export interface SourceCardSource {
  url: string;
  title: string;
  summary?: string;
}

export interface ReferenceSourceDraft {
  name: string;
  data: { type: typeof DEFAULT_REFERENCE_TYPE; url: string; content?: string };
}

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

export interface SaveReferenceDeps {
  findExisting: (sourceUrl: string) => Promise<boolean>;
  confirm: (options: { title: string; description: string }) => Promise<boolean>;
  create: (draft: ReferenceSourceDraft) => Promise<unknown>;
  toast: (text: string, kind?: "success" | "error") => void;
  notifyDataChanged: () => void;
}

const SAVE_FAILED = "保存失败，请重试";

function messageOf(error: unknown): string {
  return error instanceof Error && error.message !== "" ? error.message : SAVE_FAILED;
}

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