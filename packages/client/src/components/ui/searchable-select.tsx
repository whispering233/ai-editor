import { useState } from "react";
import type { KeyboardEvent } from "react";
import { Input } from "antd";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

export interface SearchableSelectOption {
  value: string;
  label: string;
}

export function filterOptions(
  options: readonly SearchableSelectOption[],
  q: string,
): SearchableSelectOption[] {
  const query = q.trim().toLowerCase();
  if (query === "") return [...options];
  return options.filter((o) => o.label.toLowerCase().includes(query));
}

export function SearchableSelect({
  value,
  options,
  onChange,
  placeholder,
  ariaLabel,
  fallbackLabel,
}: {
  value: string;
  options: readonly SearchableSelectOption[];
  onChange: (value: string) => void;
  placeholder: string;
  ariaLabel: string;
  fallbackLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const selected = options.find((o) => o.value === value);
  const displayLabel = selected?.label ?? (value !== "" ? (fallbackLabel ?? value) : "");

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (next) setQ("");
  }

  const filtered = filterOptions(options, q);

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") {
      if (filtered.length === 0) return;
      onChange(filtered[0].value);
      setOpen(false);
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  }

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger
        render={
          <button
            type="button"
            aria-label={ariaLabel}
            className={cn(
              "flex items-center rounded-md border border-border bg-background px-2 py-1 text-sm focus:outline-none focus-visible:border-ring",
              displayLabel === "" && "text-muted-foreground",
            )}
          >
            <span className="min-w-0 truncate">
              {displayLabel === "" ? placeholder : displayLabel}
            </span>
            <span aria-hidden="true" className="ml-1 shrink-0 text-muted-foreground">
              &#9662;
            </span>
          </button>
        }
      />
      <PopoverContent className="flex w-64 flex-col gap-2 p-2">
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="搜索…"
          aria-label={`${ariaLabel}搜索`}
          autoFocus
        />
        <div className="flex max-h-56 flex-col gap-0.5 overflow-y-auto">
          <button
            type="button"
            onClick={() => {
              onChange("");
              setOpen(false);
            }}
            className={cn(
              "flex min-w-0 items-center rounded-md px-2 py-1.5 text-left text-sm text-foreground hover:bg-muted hover:text-foreground",
              value === "" && "bg-muted/70",
            )}
          >
            {placeholder}
          </button>
          {filtered.length === 0 ? (
            <p className="px-2 py-3 text-center text-xs text-muted-foreground">无匹配选项</p>
          ) : (
            filtered.map((o) => (
              <button
                key={o.value}
                type="button"
                onClick={() => {
                  onChange(o.value);
                  setOpen(false);
                }}
                className={cn(
                  "flex min-w-0 items-center rounded-md px-2 py-1.5 text-left text-sm text-foreground hover:bg-muted hover:text-foreground",
                  o.value === value && "bg-muted/70",
                )}
              >
                <span className="min-w-0 truncate">{o.label}</span>
              </button>
            ))
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
