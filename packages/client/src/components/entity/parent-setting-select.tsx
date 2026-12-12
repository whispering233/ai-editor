import { useEffect, useState } from "react";
import { Button, Input } from "antd";
import type { EntitySummary } from "@whispering233/ai-editor-shared";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { listEntities } from "../../lib/api";
import { cn } from "../../lib/utils";
import { FieldError } from "@/components/ui/field-error";
import { SEARCH_DEBOUNCE_MS } from "../../lib/ui-timing";

const CANDIDATE_LIMIT = 100;

export function ParentSettingSelect({
  value,
  valueName,
  excludeIds,
  onChange,
  placeholder = "上级设定（选填）",
}: {
  value: string | null;
  valueName?: string;
  excludeIds?: string[];
  onChange: (id: string | null) => void;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [candidates, setCandidates] = useState<EntitySummary[] | null>(null);
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  async function loadCandidates() {
    setLoading(true);
    setFailed(false);
    try {
      const res = await listEntities("setting", {
        q: q.trim() || undefined,
        limit: CANDIDATE_LIMIT,
        sort: "name",
      });
      setCandidates(
        excludeIds && excludeIds.length > 0
          ? res.items.filter((c) => !excludeIds.includes(c.id))
          : res.items,
      );
    } catch {
      setCandidates(null);
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!open) return;
    void loadCandidates();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => void loadCandidates(), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [q, open]);

  const displayName = value
    ? (valueName ?? candidates?.find((c) => c.id === value)?.name ?? value)
    : "";

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button title={value ? `上级设定：${displayName}` : placeholder}>
            {value ? (
              `上级：${displayName}`
            ) : (
              <span className="text-muted-foreground">{placeholder}</span>
            )}
            <span aria-hidden="true" className="text-muted-foreground">
              &#9662;
            </span>
          </Button>
        }
      />
      <PopoverContent className="flex w-72 flex-col gap-2 p-2">
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="搜索设定名称…"
          autoFocus
        />
        <div className="flex max-h-56 flex-col gap-0.5 overflow-y-auto">
          {loading && candidates === null ? (
            <p className="px-2 py-3 text-center text-xs text-muted-foreground">加载中…</p>
          ) : failed ? (
            <div className="flex items-center justify-between gap-2 px-2 py-3">
              <FieldError as="span">列表加载失败</FieldError>
              <Button size="small" onClick={() => void loadCandidates()}>
                重试
              </Button>
            </div>
          ) : candidates !== null && candidates.length === 0 ? (
            <p className="px-2 py-3 text-center text-xs text-muted-foreground">
              {q ? "没有匹配的设定" : "还没有其他设定"}
            </p>
          ) : (
            candidates?.map((c) => {
              const category = typeof c.summary?.category === "string" ? c.summary.category : "";
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    onChange(c.id);
                    setOpen(false);
                  }}
                  className={cn(
                    "flex min-w-0 items-baseline gap-2 rounded-md px-2 py-1.5 text-left text-sm text-foreground hover:bg-muted hover:text-foreground",
                    c.id === value && "bg-muted/70",
                  )}
                >
                  <span className="min-w-0 truncate">{c.name}</span>
                  {category && (
                    <span className="shrink-0 text-xs text-muted-foreground">{category}</span>
                  )}
                </button>
              );
            })
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
