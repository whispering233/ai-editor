import { SectionCard } from "../ui/section-card";
import { TypeChip } from "../ui/tag-chip";
import { desktopBridge } from "../../lib/desktop";
import { formatShortcutKey, isApplePlatform, SHORTCUTS } from "../../lib/shortcuts";

export function ShortcutsSection() {
  const apple = isApplePlatform(typeof navigator === "undefined" ? "" : navigator.userAgent);
  const isDesktop = desktopBridge() !== null;
  const items = SHORTCUTS.filter((item) => !item.desktopOnly || isDesktop);
  return (
    <SectionCard title="快捷键">
      <p className="mb-2 text-xs text-muted-foreground">以下快捷键在应用内任意页面生效</p>
      <ul>
        {items.map((item) => (
          <li
            key={item.id}
            className="flex items-center gap-3 border-b border-border/50 py-2 last:border-b-0"
          >
            <TypeChip className="shrink-0">{formatShortcutKey(item.key, apple, item.shift)}</TypeChip>
            <span className="text-sm">{item.description}</span>
          </li>
        ))}
      </ul>
    </SectionCard>
  );
}
