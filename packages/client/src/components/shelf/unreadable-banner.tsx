// 根首页「读不出的工作区」提示条（T05）：不静默跳过坏书，也不让一本坏书挡住整张书架。
//
// 数据 = `GET /project/list` 的 `unreadable`（两个 kind 目录共用一张表 ⇒ 渲染在两分区之上）。
// 布局按条数选：单条 `row`、多条 `stack`（`error-banner` 的两种布局都在这里被调用，不另起形态）。
// **原始错误消息只进 `title`**：可见面给目录名 + 路径，排障细节悬停可读。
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