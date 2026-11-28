// 时间轴组块（G2.3，G2 布局线框：时间点组块）
// 职责：组标题行（大圆点 + 左侧折叠按钮 + 时间点名；右侧：事件计数 + [+ 在此时间点新建事件] +
// [移入回收站]）+ 组内事件堆叠；**未挂载兜底区复用本组件**（timepoint = null）。
// 组标题行对齐大纲交互模式——双击 = 时间点详情（#/timepoints/:id 通用实体详情页，一级化）、
// 点击时间点名 = 行内编辑（Enter 提交 / Esc 取消 / 失焦保存）、**重命名按钮已移除**（只留删除；
// AskAiButton 已移除——右键菜单替代（注入会话上下文 + 建立关联））。
// 拖拽柄视觉已移除（O3）：draggable 仍设在组标题行根，悬停 title 提示拖拽能力，无 GripVertical 图标。
// 折叠按钮位序（O4）：移至组标题**左侧**（标题前，同大纲页折叠箭头在标题左边），不再靠右。
// 拖拽（G2 双轨）：
// - 时间点整组拖拽：draggable 设在**组标题行根**（组内事件行各自 draggable——G2 恢复单条拖拽，
// 两者是兄弟节点不嵌套，无 F4 防误拖冲突）；dragover/drop 以标题行中点判定插入位（容器协调）
// - 未挂载区**不可拖拽**（无时间点可排，线框）；组内事件可拖入（move_to null 移除挂载）
// 行内编辑（点击时间点名进入，替代原「重命名」按钮）：Enter 提交（onRename 回调交页面
// PUT + 刷新）、Esc 取消、失焦保存；saving 守卫防 Enter+blur 双提交（悲观提交：提交期间保持编辑态，
// 成功后退出——同大纲 busy 守卫语义）；编辑态禁用标题行拖拽（防输入误拖）。
// 折叠（collapsed）：折叠后仅标题行、轴线仍连续（容器级贯穿）；折叠按钮 aria-expanded。
// 视觉全走 tokens（纪律）：无硬编码色类。
import { useState } from "react";
import type { DragEvent, MouseEvent } from "react";
import { Button, Input } from "antd";
import type { EntitySummary } from "@whispering233/ai-editor-shared";
import { DeleteOutlined, PlusOutlined, RightOutlined } from "@ant-design/icons";
import { RowContextMenu } from "../entity/row-context-menu";
import { DropIndicator } from "../ui/drop-indicator";
import { cn } from "../../lib/utils";
import { useSaveShortcut } from "../../lib/save-shortcut";
import { TimelineEvent, type EventDragHandlers } from "./TimelineEvent";
import { MAX_ENTITY_NAME_CHARS } from "@whispering233/ai-editor-shared";

/** 拖拽来源（G2 双轨：时间点整组 / 事件单条；容器协调用，经 dataTransfer + ref 双通道） */
export type TimelineDragSource = { kind: "timepoint"; id: string } | { kind: "event"; id: string };

interface TimelineGroupBlockProps {
  /** 时间点实体（null = 未挂载兜底区：标题「未挂载」italic muted、不可拖拽、无重命名/组内新建） */
  timepoint: EntitySummary | null;
  /** 组 id（时间点 id；未挂载区恒 ""） */
  groupId: string;
  /** 组内事件（已按事件全局 sort_order 投影序） */
  events: EntitySummary[];
  collapsed: boolean;
  /** 拖拽来源（容器状态；本组/本组事件行拖拽中 → opacity-50；未挂载区无来源可命中） */
  dragSource: TimelineDragSource | null;
  /** 拖拽在途（防并发；draggable 禁用） */
  busy: boolean;
  occursCount: (id: string) => number;
  hasOccursData: boolean;
  /** 插入指示线（S13 模式：组块上下边缘） */
  showInsertBefore: boolean;
  showInsertAfter: boolean;
  onToggleCollapse: () => void;
  /** 重命名提交（页面执行 PUT /entity/timepoint/:id { name } + toast + 刷新；仅时间点组） */
  onRename: (id: string, name: string) => Promise<void>;
  /** 移入回收站（页面直接软删，不弹确认；仅时间点组） */
  onDeleteTimepoint: (tp: EntitySummary) => void;
  /** 标题行「+ 在此时间点新建事件」（页面打开带预挂载的新建对话框；仅时间点组） */
  onAddEventAt: (timepointId: string) => void;
  /** 组标题行双击 → 时间点详情（页面跳 #/timepoints/:id；仅时间点组） */
  onDetailTimepoint: (tp: EntitySummary) => void;
  // 组标题行拖拽（时间点整组；容器装配）
  onDragStart: (e: DragEvent<HTMLDivElement>) => void;
  onDragEnd: () => void;
  onDragOver: (e: DragEvent<HTMLDivElement>) => void;
  onDrop: (e: DragEvent<HTMLDivElement>) => void;
  // 组内事件行拖拽（容器统一装配，转发给每个 TimelineEvent）
  eventDrag: EventDragHandlers;
  /** 行级插入指示线判定（事件拖拽落点；由容器 dropTarget 状态计算） */
  eventInsertLines: (eventId: string) => { before: boolean; after: boolean };
  onDetail: (ev: EntitySummary) => void;
  /** 事件名行内编辑提交（页面执行 PUT /entity/event/:id { name }；失败抛错——页面 toast） */
  onEditName: (id: string, name: string) => Promise<void>;
  onDelete: (ev: EntitySummary) => void;
  /** 建立关联成功后的数据刷新（页面 reloadTick+1；时间点行右键菜单用） */
  onRelationCreated: () => void;
  /** 新建成功待聚焦（A2：临时高亮组标题行 3s；未挂载区恒 false） */
  highlighted?: boolean;
}

export function TimelineGroupBlock({
  timepoint,
  groupId,
  events,
  collapsed,
  dragSource,
  busy,
  occursCount,
  hasOccursData,
  showInsertBefore,
  showInsertAfter,
  onToggleCollapse,
  onRename,
  onDeleteTimepoint,
  onAddEventAt,
  onDetailTimepoint,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDrop,
  eventDrag,
  eventInsertLines,
  onDetail,
  onEditName,
  onDelete,
  onRelationCreated,
  highlighted = false,
}: TimelineGroupBlockProps) {
  // 行内编辑（点击时间点名进入，替代原「重命名」按钮；Enter 提交 / Esc 取消 / 失焦保存）
  const [editing, setEditing] = useState(false);
  const [nameValue, setNameValue] = useState("");
  /** 提交在途（防 Enter+blur 双提交；悲观提交：提交期间保持编辑态，成功后退出——同大纲 busy 守卫语义） */
  const [saving, setSaving] = useState(false);
  const isUngrouped = timepoint === null;
  const title = isUngrouped ? "未挂载" : timepoint.name;
  // 拖拽态（G2 双轨：时间点整组 / 事件单条——拖拽来源命中本组/本行 → opacity-50）
  const groupDragging =
    dragSource !== null && dragSource.kind === "timepoint" && dragSource.id === groupId;

  function startRename() {
    if (timepoint === null) return;
    setNameValue(timepoint.name);
    setEditing(true);
  }

  /** Enter/失焦提交：trim 后空/未变 → 退出编辑不发请求；否则交页面（PUT + toast + 刷新）；
   * saving 守卫防 Enter+blur 双提交（悲观提交：提交期间保持编辑态，成功后退出——同大纲 busy 守卫语义）；
   * 失败保持编辑态 + 保留输入值（页面已 toast，此处 catch 吞掉防 unhandled rejection）——同大纲 editFailureRecovery */
  async function commitRename() {
    if (timepoint === null || saving) return;
    const name = nameValue.trim();
    if (name === "" || name === timepoint.name) {
      setEditing(false);
      return;
    }
    setSaving(true);
    try {
      await onRename(timepoint.id, name);
      setEditing(false);
    } catch {
      // 失败保持编辑态（setEditing(false) 未执行）+ 输入值保留，可修正后重试；页面已 toast，不重复提示
      return false; // 保存失败：Ctrl+S 据此不生成备份
    } finally {
      setSaving(false);
    }
  }

  // Ctrl/Cmd+S（B2）：重命名编辑中 → 提交（Enter 同语义）；未编辑时不参与
  useSaveShortcut(() => commitRename(), editing);

  /** 组标题行双击：双击 = 时间点详情（#/timepoints/:id——通用实体详情页承载，
   * 无独立时间点详情路由；不用 #/timeline/:id 是因为 TimelineDetail 会把 timepoint 当事件渲染
   * （eventFormFromDetail），而通用实体详情页可正常渲染 timepoint 纯名称表单）；
   * 冲突防护：双击标题 = 编辑（第一击已把 span 换成输入框，dblclick 的
   * target 是输入框被 closest 拦截；极端时序下 target 仍是标题 span 时由 editing 守卫拦截）；
   * 双击按钮区同样不跳详情；未挂载区无详情 */
  function handleRowDoubleClick(e: MouseEvent<HTMLDivElement>) {
    if (timepoint === null) return;
    if ((e.target as HTMLElement).closest("button, input, a")) return;
    if (editing) return;
    onDetailTimepoint(timepoint);
  }

  return (
    <div className="relative flex flex-col gap-2">
      {/* 插入指示线（S13 模式：目标组块上下边缘，跨圆点列与内容；共享 DropIndicator） */}
      {showInsertBefore && <DropIndicator position="top" />}
      {showInsertAfter && <DropIndicator position="bottom" />}
      {/* 组标题行（draggable：时间点整组拖拽，无视觉拖拽柄（O3）；未挂载区/编辑态不 draggable；
          双击 = 时间点详情（onDoubleClick，编辑态/按钮区/未挂载区不触发）；
          行级右键菜单（RowContextMenu）——注入会话上下文（focus_entity_type=timepoint）+
          建立关联（timepoint 源端点）；未挂载区无时间点实体（无焦点/关联语义）、编辑态不干扰输入，
          两种情况退化为普通 div */}
      {(() => {
        // 组标题行根 props（右键菜单 trigger 与普通 div 共用）
        const rowProps = {
          // A2：新建即聚焦锚点（组标题行可聚焦，focusNewItem 按此属性定位）
          "data-timepoint-id": isUngrouped ? undefined : groupId,
          tabIndex: isUngrouped ? undefined : -1,
          draggable: !isUngrouped && !busy && !editing,
          onDragStart,
          onDragEnd,
          onDragOver,
          onDrop,
          onDoubleClick: handleRowDoubleClick,
          title: !isUngrouped ? "拖拽调整时间点顺序（组内事件不动）" : undefined,
          className: cn(
            "flex items-start",
            !isUngrouped && groupDragging && "opacity-50",
            highlighted && "rounded-md bg-primary/10 ring-1 ring-primary/30 ring-inset",
          ),
        };
        // 组标题行内容（圆点列 + 内容列）
        const rowChildren = (
          <>
            {/* 大圆点（F4 样式：mx-auto 居中于轴线列，圆心 = 轴线；z-10 + 不透明背景盖住穿过的轴线；
                mt-[6px] = 组标题文字中心（标题行 py-1 4px + text-sm 行盒中心 10px = 14px，
                圆点 16px 中心 offset 8px → 14 - 8 = 6px）；未挂载区虚线弱化（italic muted 配套） */}
            <div className="w-[22px] shrink-0">
              <span
                aria-hidden="true"
                className={cn(
                  "relative z-10 mx-auto mt-[6px] block size-4 rounded-full border-2 bg-background",
                  isUngrouped ? "border-dashed border-border" : "border-primary",
                )}
              />
            </div>
            {/* px-3：与事件卡（TimelineEvent 内容卡 px-3）同水平内边距——组标题行的右侧按钮列
                （事件计数/加事件/移入回收站）与事件行的删除按钮列垂直对齐，不再错开 12px */}
            <div className="flex min-w-0 flex-1 items-center gap-2 px-3 py-1">
              {/* 折叠/展开按钮（O4：移至组标题左侧、标题前，同大纲页折叠箭头位序；折叠后仅标题行） */}
              <Button
                color="default" variant="text"
                size="small"
                draggable={false}
                aria-expanded={!collapsed}
                aria-label={`${collapsed ? "展开" : "折叠"}「${title}」组`}
                onClick={onToggleCollapse}
                icon={
                  /* chevron 展开旋转惯例：折叠时横指，展开时向下 */
                  <RightOutlined
                    className={cn(
                      "text-base transition-transform duration-200",
                      !collapsed && "rotate-90",
                    )}
                  />
                }
              />
              {editing ? (
                <div className="w-40">
                  <Input
                    size="small"

                    autoComplete="off"
                    autoFocus
                    value={nameValue}
                    onChange={(e) => setNameValue(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault(); // 对齐大纲 handleEditKeyDown：防未来被包进 form 触发提交
                        void commitRename();
                      } else if (e.key === "Escape") {
                        setEditing(false);
                      }
                    }}
                    onBlur={() => void commitRename()}
                    maxLength={MAX_ENTITY_NAME_CHARS}
                    aria-label="时间点名称"
                  />
                </div>
              ) : (
                <span
                  className={cn(
                    "min-w-0 truncate text-sm font-medium",
                    // 未挂载区占位样式（与正常组标题区分——muted 斜体；不可编辑）
                    isUngrouped
                      ? "text-muted-foreground italic"
                      : "cursor-text text-foreground hover:underline",
                  )}
                  title={title}
                  onClick={(e) => {
                    if (timepoint === null) return; // 未挂载区不可编辑
                    e.stopPropagation(); // 标题单击 = 编辑而非其他行为（冲突设计）
                    startRename();
                  }}
                >
                  {title}
                </span>
              )}
              {/* 右侧信息与操作区（H5：事件计数、在此时间点新建事件、移入回收站全部靠右；
                  折叠按钮已移至左侧（O4）；重命名按钮已移除——点击标题行内编辑；
                  AskAiButton 已移除——右键菜单替代） */}
              <span className="ml-auto flex shrink-0 items-center gap-1">
                <span className="shrink-0 text-xs text-muted-foreground">
                  {events.length} 个事件
                </span>
                {/* 在此时间点新建事件（H5：图标按钮，减少文字干扰） */}
                {timepoint !== null && !editing && (
                  <Button
                    color="default" variant="text"
                    size="small"
                    draggable={false}
                    title="在此时间点新建事件"
                    aria-label={`在此时间点新建事件`}
                    onClick={() => onAddEventAt(groupId)}
                    icon={<PlusOutlined className="text-sm" />}
                  />
                )}
                {/* 移入回收站（H1：时间点组标题直接显示删除图标——用户反馈缺失删除入口；
                    H2：点击直接软删不弹确认；未挂载区不渲染） */}
                {timepoint !== null && !editing && (
                  <Button
                    color="default" variant="text"
                    size="small"
                    draggable={false}
                    title="移入回收站"
                    aria-label={`移入回收站「${timepoint.name}」`}
                    onClick={() => onDeleteTimepoint(timepoint)}
                    icon={<DeleteOutlined className="text-sm" />}
                  />
                )}
              </span>
            </div>
          </>
        );
        // 未挂载区（timepoint=null）无时间点实体、编辑态不干扰输入 → 普通 div
        return timepoint !== null && !editing ? (
          <RowContextMenu
            focus={{ focus_entity_type: "timepoint", focus_entity_id: groupId }}
            source={{ type: "timepoint", id: groupId, name: timepoint.name }}
            onCreated={onRelationCreated}
            trigger={<div {...rowProps} />}
          >
            {rowChildren}
          </RowContextMenu>
        ) : (
          <div {...rowProps}>{rowChildren}</div>
        );
      })()}
      {/* 组内事件堆叠（折叠隐藏组内事件，标题行仍在、轴线连续贯穿；各自不再画线） */}
      {!collapsed && (
        <div className="flex flex-col gap-2">
          {events.map((ev) => {
            const lines = eventInsertLines(ev.id);
            return (
              <TimelineEvent
                key={ev.id}
                ev={ev}
                occursCount={occursCount}
                hasOccursData={hasOccursData}
                dragging={
                  dragSource !== null && dragSource.kind === "event" && dragSource.id === ev.id
                }
                busy={busy}
                showInsertBefore={lines.before}
                showInsertAfter={lines.after}
                eventDrag={eventDrag}
                onDetail={onDetail}
                onEditName={onEditName}
                onDelete={onDelete}
                onRelationCreated={onRelationCreated}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}
