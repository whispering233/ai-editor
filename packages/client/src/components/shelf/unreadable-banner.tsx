import type { ProjectListUnreadable } from "@whispering233/ai-editor-shared";
import { ErrorBanner } from "@/components/ui/error-banner";

export function UnreadableShelfBanner({
  items,
  onRetry,
}: {
  items: readonly ProjectListUnreadable[];
  onRetry: () => void;
}) {
  if (items.length === 0) return null;
  return (
    <ErrorBanner
      className="mt-4"
      layout={items.length > 1 ? "stack" : "row"}
      onRetry={onRetry}
      message={
        <span className="flex min-w-0 flex-col gap-1">
          <span>有 {items.length} 个工作区的 project.json 读不出来：</span>
          {items.map((item) => (
            <span
              key={item.path}
              className="min-w-0 truncate"
              title={`${item.path}\n${item.reason}`}
            >
              {item.name} · {item.path}
            </span>
          ))}
          <span>在文件管理器里修好或删掉该目录后重试。</span>
        </span>
      }
    />
  );
}