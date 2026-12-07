// 批注抽屉（写作页页头「批注」入口打开）
//
// 契约 = `docs/design/95-annotations.md` §5、`docs/ui/DESIGN.md` `writing-page`「批注」。
// 抽屉姿势与 `chapter-history-drawer.tsx` 同款（右贴边 / 480px / zIndex 40 / 无遮罩 /
// 打开期间右栏聊天临时收起），**理由也相同**：作者要一边看正文一边读意见，遮罩会把正文压暗。
//
// 与历史的差别：这里的主操作是**生成**（「审这一章」），落库由 AI 的 `submit_annotations` 完成；
// 每行只有三态操作，没有编辑 / 删除（v1 口径：作者只处置，不改写 AI 的意见）。
import { useEffect } from "react";
import { Button, Drawer } from "antd";
import type { AnnotationStatus } from "@whispering233/ai-editor-shared";
import {
  ANNOTATION_ACTION_LABELS,
  ANNOTATION_EMPTY_TEXT,
  ANNOTATION_ORPHAN_LABEL,
  ANNOTATION_REVIEWING_TEXT,
  ANNOTATION_STATUS_LABELS,
  type AnnotationRow,
} from "../../lib/annotation-review";
import { cn } from "../../lib/utils";
import { useUiStore } from "../../stores/ui";

/** 抽屉宽度（与章历史同档：原句 + 意见首行 + 状态在 480 下一行放得完） */
const DRAWER_WIDTH = 480;

/** 三态动作的展示顺序（待处理 → 已处理 → 已忽略；当前态的按钮不重复出现） */
const ACTIONS: AnnotationStatus[] = ["resolved", "dismissed", "open"];

/**
 * 抽屉列表（纯展示、导出供单测）：命中行在前，orphan 沉底并单独标题。
 * 行是原生 `<button>`（键盘可达），不套 antd 组件（`.ant-btn` 会注入 `position: relative`）。
 */
export function AnnotationList({
  rows,
  onSelect,
  onStatusChange,
  busyId,
  selectedId,
}: {
  rows: AnnotationRow[];
  onSelect: (id: string) => void;
  onStatusChange: (id: string, status: AnnotationStatus) => void;
  /** 该行正在提交状态变更（按钮禁用，防连点） */
  busyId: string | null;
  /** 当前选中的行（点正文高亮 / 点行都会置它；抽屉关闭即清空） */
  selectedId: string | null;
}) {
  if (rows.length === 0) {
    return <p className="text-sm text-muted-foreground">{ANNOTATION_EMPTY_TEXT}</p>;
  }
  // 顺序由 lib 的 `annotationRows` 决定（orphan 已沉底）：这里只在第一条 orphan 前插分组标题，
  // 不再二次 filter——两处各分一次区就是两份排序口径（谁改一处都不报错）
  const firstOrphanIndex = rows.findIndex((row) => row.orphan);
  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-col gap-1">
        {rows.map((row, index) => (
          <li key={`group-${row.id}`} className="contents">
            {index === firstOrphanIndex && (
              <p className="px-1 pt-1 text-xs text-muted-foreground">{ANNOTATION_ORPHAN_LABEL}</p>
            )}
            <AnnotationRowItem
              row={row}
              onSelect={onSelect}
              onStatusChange={onStatusChange}
              busy={busyId === row.id}
              selected={selectedId === row.id}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}

function AnnotationRowItem({
  row,
  onSelect,
  onStatusChange,
  busy,
  selected,
}: {
  row: AnnotationRow;
  onSelect: (id: string) => void;
  onStatusChange: (id: string, status: AnnotationStatus) => void;
  busy: boolean;
  selected: boolean;
}) {
  return (
    <li className="rounded-md border border-border">
      <button
        type="button"
        aria-current={selected ? "true" : undefined}
        onClick={() => onSelect(row.id)}
        title={row.orphan ? "这一条在当前正文里找不到位置" : "跳到正文"}
        className={cn(
          "flex w-full flex-col gap-0.5 rounded-t-md px-2 py-1.5 text-left",
          selected ? "bg-accent" : "hover:bg-accent",
        )}
      >
        <span className="flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
            {row.orphan ? `${ANNOTATION_ORPHAN_LABEL} · ${row.quote}` : row.quote}
          </span>
          <span className="shrink-0 text-xs text-muted-foreground">
            {ANNOTATION_STATUS_LABELS[row.status]}
          </span>
        </span>
        <span className="truncate text-sm">{row.body}</span>
      </button>
      <div className="flex items-center justify-end gap-1 px-2 pb-1.5">
        {ACTIONS.filter((status) => status !== row.status).map((status) => (
          <Button
            key={status}
            size="small"
            type="text"
            disabled={busy}
            onClick={() => onStatusChange(row.id, status)}
          >
            {ANNOTATION_ACTION_LABELS[status]}
          </Button>
        ))}
      </div>
    </li>
  );
}

export interface AnnotationDrawerProps {
  chapterTitle: string;
  rows: AnnotationRow[];
  /** 首次加载中（列表尚未回来） */
  loading: boolean;
  /** 本轮审稿在途（按钮禁用 + 「审稿中…」） */
  reviewing: boolean;
  /** 状态变更在途的行 id */
  busyId: string | null;
  /** 选中的行（点正文高亮或点行时置位） */
  selectedId: string | null;
  error: string | null;
  onRequestReview: () => void;
  onSelect: (id: string) => void;
  onStatusChange: (id: string, status: AnnotationStatus) => void;
  onClose: () => void;
}

export function AnnotationDrawer({
  chapterTitle,
  rows,
  loading,
  reviewing,
  busyId,
  selectedId,
  error,
  onRequestReview,
  onSelect,
  onStatusChange,
  onClose,
}: AnnotationDrawerProps) {
  const setChatPanelSuppressed = useUiStore((s) => s.setChatPanelSuppressed);

  // 右栏临时收起（瞬态）：卸载 = 抽屉关闭 / 换章 / 离开写作页，一律还原用户的栏位偏好
  useEffect(() => {
    setChatPanelSuppressed(true);
    return () => useUiStore.getState().setChatPanelSuppressed(false);
  }, [setChatPanelSuppressed]);

  return (
    <Drawer
      open
      placement="right"
      size={DRAWER_WIDTH}
      zIndex={40}
      /* 无遮罩：作者要一边看正文一边读意见（同章历史抽屉） */
      mask={false}
      title={`批注 · ${chapterTitle}`}
      onClose={onClose}
      footer={
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground">
            批注只锚定原句，不改正文；改不改由你决定
          </span>
          <Button type="primary" loading={reviewing} onClick={onRequestReview}>
            {reviewing ? ANNOTATION_REVIEWING_TEXT : "审这一章"}
          </Button>
        </div>
      }
    >
      {error !== null && <p className="mb-2 text-sm text-error-text">{error}</p>}
      {loading ? (
        <p className="text-sm text-muted-foreground">加载中…</p>
      ) : (
        <AnnotationList
          rows={rows}
          onSelect={onSelect}
          onStatusChange={onStatusChange}
          busyId={busyId}
          selectedId={selectedId}
        />
      )}
    </Drawer>
  );
}
