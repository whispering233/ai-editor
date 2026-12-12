import { useState } from "react";
import { Button } from "antd";
import { SaveOutlined } from "@ant-design/icons";
import { createEntity, listEntities } from "../../lib/api";
import { saveReferenceFromCard } from "../../lib/reference-source";
import { useUiStore } from "../../stores/ui";

export interface SourceCardView {
  url: string;
  title: string;
  summary?: string;
  meta: string;
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
}

function link(value: unknown): { url: string; host: string } | null {
  if (typeof value !== "string") return null;
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  return { url: value, host: parsed.hostname.replace(/^www\./, "") };
}

function formatCount(count: number): string {
  return String(count).replace(/\B(?=(\d{3})+$)/g, ",");
}

function formatDate(value: string | undefined): string | null {
  return value !== undefined && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : null;
}

function searchCard(item: unknown): SourceCardView | null {
  if (typeof item !== "object" || item === null) return null;
  const hit = item as Record<string, unknown>;
  const target = link(hit.url);
  if (target === null) return null;
  const date = formatDate(text(hit.date));
  return {
    url: target.url,
    title: text(hit.title) ?? target.host,
    summary: text(hit.summary) ?? text(hit.content),
    meta: date === null ? target.host : `${target.host} · ${date}`,
  };
}

function fetchCard(value: unknown): SourceCardView | null {
  if (typeof value !== "object" || value === null) return null;
  const page = value as Record<string, unknown>;
  if (typeof page.content !== "string") return null;
  const target = link(page.url);
  if (target === null) return null;
  return {
    url: target.url,
    title: `已读取：${text(page.title) ?? target.host}`,
    meta: `${target.host} · ${formatCount(page.content.length)} 字`,
  };
}

export function parseSourceCards(toolName: string, result: unknown): SourceCardView[] | null {
  if (typeof result !== "string") return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(result);
  } catch {
    return null;
  }
  if (toolName === "web_search") {
    if (!Array.isArray(parsed)) return null;
    const cards = parsed.map(searchCard).filter((card): card is SourceCardView => card !== null);
    return cards.length > 0 ? cards : null;
  }
  if (toolName === "fetch_content") {
    const card = fetchCard(parsed);
    return card === null ? null : [card];
  }
  return null;
}

function SourceCard({ card }: { card: SourceCardView }) {
  const [saving, setSaving] = useState(false);

  async function save() {
    if (saving) return;
    setSaving(true);
    try {
      await saveReferenceFromCard(card, {
        findExisting: async (sourceUrl) =>
          (await listEntities("reference", { url: sourceUrl, limit: 1 })).total > 0,
        confirm: (options) => useUiStore.getState().confirm(options),
        create: (draft) => createEntity("reference", draft),
        toast: (text, kind) => useUiStore.getState().showToast(text, kind),
        notifyDataChanged: () => useUiStore.getState().notifyDataChanged(),
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex items-start gap-1 rounded-md border px-2 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-accent">
      <a href={card.url} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1">
        <span className="line-clamp-2 text-foreground">{card.title}</span>
        {card.summary === undefined ? null : (
          <span className="mt-1 line-clamp-1">{card.summary}</span>
        )}
        <span className="mt-1 block">{card.meta}</span>
      </a>
      <Button
        color="default" variant="text"
        size="small"
        icon={<SaveOutlined />}
        title="存为参考资料"
        aria-label="存为参考资料"
        loading={saving}
        disabled={saving}
        onClick={() => void save()}
      />
    </div>
  );
}

export function SourceCardList({ cards }: { cards: SourceCardView[] }) {
  return (
    <div className="space-y-1">
      {cards.map((card, index) => (
        <SourceCard key={`${card.url}-${index}`} card={card} />
      ))}
    </div>
  );
}
