// 剧情推演页（路由 `#/deduction` / `#/deduction/session/:id` / `#/deduction/draft/:id`；
// 契约 = docs/ui/DESIGN.md `deduction-page`）。**中栏内 master-detail**：左 = 推演 rail
// （推演 + 副大纲两段式，无页内 tab），右 = 工作台。
//
// 本卡只落**页面骨架**（K7）：
// - 路由三形态：`#/deduction` 无选中（工作台空态）；`session/:id` 推演工作台；`draft/:id` 副大纲详情
// - rail 两段（`GET /deduction/sessions` + `GET /deduction/drafts`）+ 新建推演弹窗
// - 宽度与收起持久化（hooks/use-deduction-rail，key `ai-editor:deduction-rail`）
// 工作台主体留占位：三列对照 / 面包屑 / 生成（含重跑）属 K8，参数面板 / 副大纲详情 / 提升属 K9。
//
// **选中唯一来源 = URL**：本页不存选中态，行单击 = `navigate`；刷新 / 深链 / 前进后退都按 URL 收敛。
// 数据：rail 两段一次性并行拉（页壳持有，两段不同源）；刷新走 MainToolbar 的既有全局信号
// （hooks/use-data-refresh），在途态由 apiFetch 自动计数（lib/inflight），本页不养 loading 布尔。
// 窄屏（<1024px）两级互斥（同大纲 / 设定页）：`#/deduction` 显示 rail 全宽；`session/:id` /
// `draft/:id` 显示工作台全宽 + 顶部 32px「剧情推演」返回条。
// 未保存守卫在 K7 无草稿源（rail 只读、工作台是占位），随 K9 的副大纲表单一起接入。
import { useCallback, useEffect, useMemo, useState } from "react";
import type { FormEvent, ReactNode, RefObject } from "react";
import { Button, Input, Select } from "antd";
import {
  ArrowLeftOutlined,
  CheckOutlined,
  PlusOutlined,
} from "@ant-design/icons";
import type {
  DeductionDraftSummary,
  DeductionSession,
} from "@whispering233/ai-editor-shared";
import { MAX_DEDUCTION_NAME_CHARS } from "@whispering233/ai-editor-shared";
import { PanelHeader } from "@/components/ui/panel-header";
import { PanelToggleButton } from "@/components/ui/panel-toggle-button";
import { ResizeHandle } from "@/components/ui/resize-handle";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorBanner } from "@/components/ui/error-banner";
import { FieldError } from "@/components/ui/field-error";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useMediaQuery } from "@/hooks/use-media-query";
import {
  DEDUCTION_RAIL_DEFAULT_WIDTH_CSS,
  useDeductionRail,
} from "@/hooks/use-deduction-rail";
import { useDataRefresh } from "@/hooks/use-data-refresh";
import { useOutlineLoader } from "@/hooks/use-outline-loader";
import { navigate } from "@/hooks/use-route";
import {
  ApiError,
  createDeductionSession,
  getDeductionDrafts,
  getDeductionSessions,
} from "@/lib/api";
import { chapterNodeOptions, numberOutline } from "@/lib/outline-tree";
import { skeletonClass } from "@/lib/styles";
import { cn } from "@/lib/utils";
import { useProjectStore } from "@/stores/project";
import { useUiStore } from "@/stores/ui";

/** 分组标题 / 空态（caption 档，`caption-text` 契约） */
const CAPTION_CLASS = "text-xs text-muted-foreground";
/** 行尾计数（muted + 等宽数字：`N 轮` / `N 章` 右端不随名称长度抖） */
const COUNT_CLASS = "shrink-0 text-xs text-muted-foreground tabular-nums";

/** 两种带 id 形态的判别键（路由中段，见 main.tsx 的 `case "deduction"`） */
export type DeductionView = "session" | "draft";

/** 打开某条 rail 行的目标路由 */
function rowPath(view: DeductionView, id: string): string {
  return `/deduction/${view}/${id}`;
}

// ============ 工作台占位 ============

/**
 * 工作台占位（K7）：三列对照 / 参数 / 副大纲详情落地后由真实工作台替换。
 * 不给 TODO 注释——占位本身就是这一卡的产出，文案说明该形态已接通路由。
 */
function WorkbenchPlaceholder({ label }: { label: string }) {
  return (
    <div className="flex min-h-0 flex-1 items-center justify-center">
      <p className="text-sm text-muted-foreground">{label}（K8 实现）</p>
    </div>
  );
}

// ============ 左列：推演 rail ============

/** 一条 rail 行（名称 + 右端计数；副大纲已提升时多一枚「已提升」徽标） */
function DeductionRow({
  name,
  count,
  selected,
  promoted,
  onSelect,
}: {
  name: string;
  /** 右端计数文案（`N 轮` / `N 章`） */
  count: string;
  selected: boolean;
  /** 仅副大纲行：已提升 → 行尾 `CheckOutlined`（`title` = 「已提升」） */
  promoted?: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-current={selected ? "page" : undefined}
      title={name}
      className={cn(
        "flex h-8 w-full min-w-0 items-center gap-2 rounded-sm px-2 text-left text-sm text-foreground transition-colors hover:bg-muted/60",
        // 选中 = URL 选中：`bg-accent`（surface-muted）+ 文字不变色（与大纲 / 设定 rail 同一语言）
        selected && "bg-accent",
      )}
    >
      <span className="min-w-0 flex-1 truncate">{name}</span>
      {promoted === true && (
        <CheckOutlined title="已提升" className="shrink-0 text-xs text-muted-foreground" />
      )}
      <span className={COUNT_CLASS}>{count}</span>
    </button>
  );
}

/** 一段（分组标题 + 行 / 该段空态）；空态是一行 caption，不占空卡 */
function DeductionSection({
  title,
  emptyText,
  children,
}: {
  title: string;
  emptyText: string;
  /** 行列表（空数组 = 渲染 `emptyText`） */
  children: ReactNode[];
}) {
  return (
    <section className="flex flex-col">
      <p className={cn(CAPTION_CLASS, "px-2 pb-1 pt-2")}>{title}</p>
      {children.length === 0 ? (
        <p className={cn(CAPTION_CLASS, "px-2 pb-1")}>{emptyText}</p>
      ) : (
        children
      )}
    </section>
  );
}

/**
 * 推演 rail：header（`PanelHeader`——标题行 40 + 预留元信息行 24 + 1px 分割线；右端组 = `[+ 新建推演]`）
 * + 行区（自身纵向滚动）。宽度 / 收起态由壳持有（hooks/use-deduction-rail）：本栏只消费 `width`；
 * 右侧拖拽手柄由壳作为兄弟渲染。左钮走 `leading`（工作台可见时才最多两栏，窄屏不渲染）。
 */
function DeductionRail({
  railRef,
  sessions,
  drafts,
  failed,
  sessionId,
  draftId,
  width,
  className,
  leading,
  onCreate,
  onRetry,
}: {
  /** 壳要量当前渲染宽（默认宽度是 CSS 值）作拖拽起点 */
  railRef: RefObject<HTMLElement | null>;
  /** `null` = 未加载（骨架） */
  sessions: DeductionSession[] | null;
  drafts: DeductionDraftSummary[] | null;
  /** 拉取失败（有旧快照时只多一条错误条，不抹已有行） */
  failed: boolean;
  sessionId?: string;
  draftId?: string;
  /** 展开态宽度（CSS 值或像素）；不传 = 不设内联宽（窄屏全宽走 className） */
  width?: string;
  /** 覆盖类（窄屏 `w-full border-r-0`——`cn` 用 twMerge，同属性后者胜） */
  className?: string;
  /** 标题行最左的面板开关（工作台可见时的左钮） */
  leading?: ReactNode;
  /** 打开新建推演弹窗 */
  onCreate: () => void;
  /** rail 两段重拉（失败重试） */
  onRetry: () => void;
}) {
  return (
    <aside
      ref={railRef}
      style={width === undefined ? undefined : { width }}
      className={cn(
        "flex h-full min-h-0 shrink-0 flex-col border-r border-border",
        className,
      )}
    >
      <PanelHeader
        title="剧情推演"
        leading={leading}
        // 承载开关时内距走 px-6（契约：rail header 承载开关时与详情页头同侧对齐）
        insetClassName={leading === undefined ? undefined : "px-6"}
        actions={
          <Button
            color="default"
            variant="text"
            size="small"
            icon={<PlusOutlined className="text-base" />}
            onClick={onCreate}
            aria-label="新建推演"
            title="新建推演"
          />
        }
      />
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {sessions === null || drafts === null ? (
          // 尚未拉到（含失败）：失败时给错误条 + 重试，其余给骨架（与行高同节奏，加载完成不整栏跳动）
          failed ? (
            <ErrorBanner message="推演列表加载失败" onRetry={onRetry} />
          ) : (
            <div className="flex flex-col gap-1">
              {Array.from({ length: 6 }, (_, i) => (
                <div key={i} className={cn(skeletonClass, "h-8")} />
              ))}
            </div>
          )
        ) : (
          <>
            {failed && (
              <ErrorBanner className="mb-2" message="推演列表加载失败" onRetry={onRetry} />
            )}
            <DeductionSection title="推演" emptyText="还没有推演">
              {sessions.map((session) => (
                <DeductionRow
                  key={session.id}
                  name={session.name}
                  count={`${session.roundCount} 轮`}
                  selected={session.id === sessionId}
                  onSelect={() => navigate(rowPath("session", session.id))}
                />
              ))}
            </DeductionSection>
            <DeductionSection title="副大纲" emptyText="还没有副大纲">
              {drafts.map((draft) => (
                <DeductionRow
                  key={draft.id}
                  name={draft.name}
                  count={`${draft.chapterCount} 章`}
                  selected={draft.id === draftId}
                  promoted={draft.promotedAt !== null}
                  onSelect={() => navigate(rowPath("draft", draft.id))}
                />
              ))}
            </DeductionSection>
          </>
        )}
      </div>
    </aside>
  );
}

// ============ 新建推演弹窗 ============

/** 字段块（标签 + 控件 + 提示；间距由容器 gap 给） */
const FIELD_CLASS = "flex flex-col gap-1";
/** 字段标签 */
const FIELD_LABEL_CLASS = "text-sm font-medium text-foreground";

/** 新建推演弹窗（名称 + 起点章；起点章只列**可见章**，选项文案 = `第N章 标题`）
 *
 * 起点章控件用 antd `Select`（`showSearch` + `optionFilterProp="label"`）而不是公共 `SearchableSelect`：
 * 后者的浮层是自绘 `PopoverContent`（`fixed z-50` + portal 到 body），在 antd Modal
 * （`zIndexPopupBase` = 1000）里会被压在遮罩下面（见 DESIGN.md `deduction-page`「新建推演」的括号说明）。
 */
function CreateDeductionDialog({
  startChapterOptions,
  onOpenChange,
  onCreated,
}: {
  /** 起点章候选（章号由 `numberOutline` 派生，本弹窗不自算） */
  startChapterOptions: { value: string; label: string }[];
  onOpenChange: (open: boolean) => void;
  /** 创建成功（壳据此跳转 + 重拉 rail） */
  onCreated: (sessionId: string) => void;
}) {
  const [name, setName] = useState("");
  const [chapterId, setChapterId] = useState("");
  const [nameError, setNameError] = useState<string | null>(null);
  const [chapterError, setChapterError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent): Promise<void> {
    e.preventDefault();
    const trimmedName = name.trim();
    const missingName = trimmedName === "";
    const missingChapter = chapterId === "";
    setNameError(missingName ? "请填写推演名称" : null);
    setChapterError(missingChapter ? "请选择起点章" : null);
    if (missingName || missingChapter) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await createDeductionSession({
        name: trimmedName,
        // 起点 = 主大纲的章（`anchor` 必须显式带 `kind`，禁止裸 id）
        anchor: { kind: "outline", chapter_id: chapterId },
      });
      useUiStore.getState().showToast("已新建推演");
      onOpenChange(false);
      onCreated(res.session.id);
    } catch (err) {
      // 不吞错：400（名称 / 起点非法）与网络失败都留在框内可读
      setSubmitError(err instanceof ApiError ? err.message : "创建失败，请重试");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent width="md">
        <DialogHeader>
          <DialogTitle>新建推演</DialogTitle>
        </DialogHeader>
        <form id="create-deduction-form" onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className={FIELD_CLASS}>
            <p className={FIELD_LABEL_CLASS}>名称</p>
            <Input
              autoFocus
              value={name}
              maxLength={MAX_DEDUCTION_NAME_CHARS}
              disabled={submitting}
              placeholder="如：第三卷主线冲突"
              onChange={(e) => {
                setName(e.target.value);
                setNameError(null);
              }}
            />
            {nameError !== null && <FieldError>{nameError}</FieldError>}
          </div>

          <div className={FIELD_CLASS}>
            <p className={FIELD_LABEL_CLASS}>起点章</p>
            <Select
              showSearch
              optionFilterProp="label"
              value={chapterId === "" ? undefined : chapterId}
              options={startChapterOptions}
              placeholder="选择起点章"
              disabled={submitting}
              onChange={(value: string) => {
                setChapterId(value);
                setChapterError(null);
              }}
              aria-label="起点章"
            />
            {chapterError !== null && <FieldError>{chapterError}</FieldError>}
            <p className={CAPTION_CLASS}>从这一章之后开始推演（只列可见章）</p>
          </div>

          {submitError !== null && <p className="text-xs text-error-text">{submitError}</p>}

          <DialogFooter>
            <Button onClick={() => onOpenChange(false)} disabled={submitting}>
              取消
            </Button>
            <Button type="primary" htmlType="submit" loading={submitting}>
              创建
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ============ 页面壳 ============

/**
 * 剧情推演页壳：`sessionId` / `draftId` 与路由一致（都缺省 = `#/deduction` 无选中）。
 * 左列 rail 宽度 / 收起态由 hooks/use-deduction-rail 持有；收起 = 整栏不渲染、工作台吸收全宽
 * （宽度保留，展开恢复原宽）；展开入口在 rail header `leading`，收起后移到工作台顶部。
 */
export default function Deduction({
  sessionId,
  draftId,
}: {
  /** `#/deduction/session/:id` 的推演 id */
  sessionId?: string;
  /** `#/deduction/draft/:id` 的副大纲 id */
  draftId?: string;
}) {
  const config = useProjectStore((s) => s.config);
  const configLoading = useProjectStore((s) => s.configLoading);
  const outline = useProjectStore((s) => s.outline);
  // 起点章候选要读大纲：本页自己按需拉一次（树已在 store 时 store 早退，不多发请求）
  useOutlineLoader({ withMetadata: false });
  const isDesktop = useMediaQuery("(min-width: 1024px)");
  const {
    layout,
    resizing,
    railRef,
    startResize,
    moveResize,
    endResize,
    toggleCollapse,
  } = useDeductionRail(isDesktop);

  /**
   * rail 两段快照（`null` = 未加载）。`projectId` = 拉到它时所属的书：换书后旧快照视作未加载
   * （不把上一本书的推演列表摆在新书里）；拉取失败不清空已有快照（重拉失败不该抹掉列表）
   */
  const [snapshot, setSnapshot] = useState<{
    projectId: string;
    sessions: DeductionSession[];
    drafts: DeductionDraftSummary[];
  } | null>(null);
  const [failed, setFailed] = useState(false);
  const [tick, setTick] = useState(0);
  const [creating, setCreating] = useState(false);

  const projectId = config?.id ?? null;
  const current = snapshot !== null && snapshot.projectId === projectId ? snapshot : null;
  const sessions = current?.sessions ?? null;
  const drafts = current?.drafts ?? null;

  const load = useCallback(async (forProject: string) => {
    try {
      const [sessionRes, draftRes] = await Promise.all([
        getDeductionSessions(),
        getDeductionDrafts(),
      ]);
      setSnapshot({
        projectId: forProject,
        sessions: sessionRes.sessions,
        drafts: draftRes.drafts,
      });
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  // 首拉 / 换书 / 全局刷新信号（MainToolbar 刷新、AI 提案确认写库）都走同一条：拉一次两段
  useEffect(() => {
    if (projectId !== null) void load(projectId);
  }, [projectId, load, tick]);
  useDataRefresh(() => setTick((t) => t + 1));

  /** 起点章候选：**只列可见章**（软删跳过）；章号 = `numberOutline` 派生的展示编号，本页不自算 */
  const startChapterOptions = useMemo(() => {
    const labels = numberOutline(outline).labels;
    return chapterNodeOptions(outline).map((option) => ({
      value: option.id,
      label: `${labels.get(option.id) ?? ""} ${option.label}`.trim(),
    }));
  }, [outline]);

  const noProject = config === null && !configLoading;
  const railCollapsed = isDesktop && layout.collapsed;
  const hasSelection = sessionId !== undefined || draftId !== undefined;
  // rail：桌面展开态有；窄屏只在无选中（列表页）时有；桌面收起态 = 0px（不渲染 rail）
  const showRail = !railCollapsed && (isDesktop || !hasSelection);

  /** 面板开关（外端锚定）：桌面才渲染；收起后由工作台顶部承载展开钮 */
  const railToggle = isDesktop ? (
    <PanelToggleButton
      side="left"
      collapsed={railCollapsed}
      label="推演列表"
      onToggle={toggleCollapse}
    />
  ) : undefined;

  /** 工作台内容（K7 = 空态 / 占位；真实工作台见 K8 / K9） */
  let workbench: ReactNode;
  if (noProject) {
    workbench = (
      <EmptyState
        padding="sm"
        action={
          <a href="#/" className="text-sm text-muted-foreground underline hover:text-foreground">
            回到首页打开或创建书籍
          </a>
        }
      >
        未打开项目，无法查看剧情推演
      </EmptyState>
    );
  } else if (!hasSelection) {
    workbench = (
      <EmptyState
        padding="sm"
        action={
          // 无推演时给主操作（有推演时新建入口在 rail header，不重复摆两枚）
          sessions !== null && sessions.length === 0 ? (
            <Button type="primary" onClick={() => setCreating(true)}>
              新建推演
            </Button>
          ) : undefined
        }
      >
        从左栏选择一次推演，或新建一次
      </EmptyState>
    );
  } else {
    workbench = (
      <WorkbenchPlaceholder label={sessionId !== undefined ? "推演工作台" : "副大纲详情"} />
    );
  }

  return (
    <section
      className={cn(
        // -m-6 / h-[calc(100%+3rem)]：抵消中栏内容区的 p-6（同大纲页 / 设定页外壳）
        "-m-6 flex h-[calc(100%+3rem)] min-h-0 overflow-hidden",
        // 拖拽期间根容器禁文本选中（指针已 capture 在手柄上，兜底防边缘选中）
        resizing && "select-none",
      )}
    >
      {showRail && (
        <DeductionRail
          railRef={railRef}
          // 未打开项目：rail 就是空的（不给一个永远不会结束的骨架），引导在工作台列
          sessions={noProject ? [] : sessions}
          drafts={noProject ? [] : drafts}
          failed={failed}
          sessionId={sessionId}
          draftId={draftId}
          width={
            isDesktop
              ? layout.width !== null
                ? `${layout.width}px`
                : DEDUCTION_RAIL_DEFAULT_WIDTH_CSS
              : undefined
          }
          // 两栏都开时左钮在本 header 的 `leading`；窄屏全宽无邻栏 ⇒ 抹掉右边线
          leading={isDesktop ? railToggle : undefined}
          className={isDesktop ? undefined : "w-full border-r-0"}
          onCreate={() => setCreating(true)}
          onRetry={() => setTick((t) => t + 1)}
        />
      )}
      {/* 桌面展开态右边界 6px 拖拽手柄；收起态 / 窄屏不渲染 */}
      {isDesktop && !railCollapsed && (
        <ResizeHandle
          label="调整推演列表宽度"
          active={resizing}
          onStart={startResize}
          onMove={moveResize}
          onEnd={endResize}
        />
      )}
      {/* 工作台列：桌面常驻；窄屏只在有选中（详情形态）时渲染 → 两级互斥 */}
      {(isDesktop || hasSelection) && (
        <div className="flex min-h-0 min-w-0 flex-1 flex-col p-6">
          {/* 窄屏「剧情推演」返回条（32px，滚动区之外；K7 无草稿源 ⇒ 暂无未保存守卫） */}
          {!isDesktop && hasSelection && (
            <a
              href="#/deduction"
              className="flex h-8 shrink-0 items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground"
            >
              <ArrowLeftOutlined className="text-xs" />
              剧情推演
            </a>
          )}
          {/* rail 收起后的展开入口（K8 工作台页头上线后移到该 header 的 `leading`） */}
          {isDesktop && railCollapsed && (
            <div className="flex h-8 shrink-0 items-center">{railToggle}</div>
          )}
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">{workbench}</div>
        </div>
      )}

      {creating && (
        <CreateDeductionDialog
          startChapterOptions={startChapterOptions}
          onOpenChange={setCreating}
          onCreated={(id) => {
            setTick((t) => t + 1);
            navigate(rowPath("session", id));
          }}
        />
      )}
    </section>
  );
}