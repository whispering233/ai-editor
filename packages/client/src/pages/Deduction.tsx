// 剧情推演页（路由 `#/deduction` / `#/deduction/session/:id` / `#/deduction/draft/:id`；
// 契约 = docs/ui/DESIGN.md `deduction-page`）。**中栏内 master-detail**：左 = 推演 rail
// （推演 + 副大纲两段式，无页内 tab），右 = 工作台。
//
// 页面形态：路由三形态（`#/deduction` 无选中 / `session/:id` 推演工作台 / `draft/:id` 副大纲详情）；
// rail 两段（`GET /deduction/sessions` + `GET /deduction/drafts`）+ 新建推演弹窗；宽度与收起持久化
// （hooks/use-deduction-rail，key `ai-editor:deduction-rail`）。
//
// 推演工作台：页头（推演名 / 起点段 / 动作组）、路径面包屑、三列对照、生成与重跑（`POST /chat`
// 的 `context.deduction`，结果从 `tool_execution_end` 的 `details` 认领后重拉整棵树）。
// 页头另有两枚入口：**参数面板**（只改下一轮参数，已生成的轮次读各自的 `round.params`）与
// **存为副大纲**（末轮有选中才可点）；`draft/:id` = 副大纲详情（组件 `DeductionDraftDetail`）。
// 提升（含结果条 / 错误面）在详情页内完成，成功后**不跳转**（用户可能要回去再推一条）。
//
// **选中唯一来源 = URL**：本页不存选中态，行单击 = `navigate`；刷新 / 深链 / 前进后退都按 URL 收敛。
// 数据：rail 两段一次性并行拉（页壳持有，两段不同源）；刷新走 MainToolbar 的既有全局信号
// （hooks/use-data-refresh），在途态由 apiFetch 自动计数（lib/inflight），本页不养 loading 布尔。
// 窄屏（<1024px）两级互斥（同大纲 / 设定页）：`#/deduction` 显示 rail 全宽；`session/:id` /
// `draft/:id` 显示工作台全宽 + 顶部 32px「剧情推演」返回条。
// 未保存守卫不在本页壳：**注册者是持有脏表单的叶子**（副大纲详情 `DeductionDraftDetail`），
// 壳不得代注册（离开闸门是模块级单槽）。
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent, ReactNode, RefObject } from "react";
import { Button, Input, Segmented, Select } from "antd";
import {
  ArrowLeftOutlined,
  CheckOutlined,
  DeleteOutlined,
  EditOutlined,
  PlusOutlined,
  ReloadOutlined,
  SaveOutlined,
  SlidersOutlined,
  ThunderboltOutlined,
} from "@ant-design/icons";
import type {
  DeductionAnchor,
  DeductionDraftSummary,
  DeductionParams,
  DeductionRound,
  DeductionSession,
} from "@whispering233/ai-editor-shared";
import {
  DEDUCTION_OPENING_CHAPTER_COUNT,
  MAX_DEDUCTION_NAME_CHARS,
  MAX_NODE_TITLE_CHARS,
  deductionPremiseApplies,
} from "@whispering233/ai-editor-shared";
import { DeductionBreadcrumb } from "@/components/deduction/deduction-breadcrumb";
import { DeductionColumns } from "@/components/deduction/deduction-columns";
import { DeductionDraftDetail } from "@/components/deduction/deduction-draft-detail";
import { DeductionParamsDialog } from "@/components/deduction/deduction-params-dialog";
import { DeductionRenameDialog } from "@/components/deduction/deduction-rename-dialog";
import { ConfirmDialog } from "@/components/outline/dialogs";
import { canCloseConfirm } from "@/lib/confirm-dialog";
import { PanelHeader } from "@/components/ui/panel-header";
import { PanelToggleButton } from "@/components/ui/panel-toggle-button";
import { ResizeHandle } from "@/components/ui/resize-handle";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorBanner } from "@/components/ui/error-banner";
import { FieldError } from "@/components/ui/field-error";
import { SaveError } from "@/components/ui/save-error";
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
import { longTaskElapsedLabel, useElapsedSeconds } from "@/hooks/use-elapsed-seconds";
import { useOutlineLoader } from "@/hooks/use-outline-loader";
import { navigate } from "@/hooks/use-route";
import {
  ApiError,
  createDeductionDraft,
  createDeductionSession,
  createOutlineNode,
  deleteDeductionSession,
  getDeductionDrafts,
  getDeductionSession,
  getDeductionSessions,
  renameDeductionSession,
  selectDeductionCandidate,
} from "@/lib/api";
import {
  defaultDeductionParams,
  startDeductionGeneration,
  withoutDeductionPremise,
  type DeductionGenerationRequest,
} from "@/lib/deduction-generation";
import { defaultDraftName, saveAsDraftBlockedReason } from "@/lib/deduction-draft";
import {
  buildDeductionPath,
  deductionAnchorMeta,
  viewedPathLevel,
} from "@/lib/deduction-path";
import {
  numberOutline,
  ROOT_NODE_ID,
  visibleVolumeOptions,
  volumeChapterOptions,
  type VolumeOption,
} from "@/lib/outline-tree";
import { skeletonClass } from "@/lib/styles";
import { cn } from "@/lib/utils";
import { useChatStore } from "@/stores/chat";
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

/** 新建推演弹窗（名称 + 起点：章之后 / 卷末）
 *
 * 章分支只列**属于卷的可见章**（存量直挂 root 的章不列——服务端不接受，提升也没有落点卷）；
 * 卷分支只列顶层可见卷，空卷显示「卷首（暂无章）」。没有可见卷时给「新建第 1 卷」入口：
 * 建卷成功后重拉大纲并自动选中新卷。
 *
 * 起点控件用 antd `Select`（`showSearch` + `optionFilterProp="label"`）而不是公共 `SearchableSelect`：
 * 后者的浮层是自绘 `PopoverContent`（`fixed z-50` + portal 到 body），在 antd Modal
 * （`zIndexPopupBase` = 1000）里会被压在遮罩下面（见 DESIGN.md `deduction-page`「新建推演」的括号说明）。
 */
function CreateDeductionDialog({
  startChapterOptions,
  volumeOptions,
  onReloadOutline,
  onOpenChange,
  onCreated,
}: {
  /** 起点章候选（只含属于卷的可见章；章号由 `numberOutline` 派生，本弹窗不自算） */
  startChapterOptions: { value: string; label: string }[];
  /** 起点卷候选（只含顶层可见卷；`chapterCount` = 可见章数，0 = 卷首） */
  volumeOptions: VolumeOption[];
  /** 新建第 1 卷后重拉大纲（新卷要进 Select 与页头） */
  onReloadOutline: () => Promise<void>;
  onOpenChange: (open: boolean) => void;
  /** 创建成功（壳据此跳转 + 重拉 rail） */
  onCreated: (sessionId: string) => void;
}) {
  const [name, setName] = useState("");
  const [startType, setStartType] = useState<"chapter" | "volume">(
    startChapterOptions.length > 0 ? "chapter" : "volume",
  );
  const [chapterId, setChapterId] = useState("");
  const [volumeId, setVolumeId] = useState("");
  const [volumeName, setVolumeName] = useState("第 1 卷");
  const [nameError, setNameError] = useState<string | null>(null);
  const [chapterError, setChapterError] = useState<string | null>(null);
  const [volumeError, setVolumeError] = useState<string | null>(null);
  const [creatingVolume, setCreatingVolume] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const volumeSelectOptions = volumeOptions.map((volume) => ({
    value: volume.id,
    label: `${volume.label} · ${volume.chapterCount > 0 ? "卷末" : "卷首（暂无章）"}`,
  }));

  async function handleCreateVolume(): Promise<void> {
    const title = volumeName.trim();
    if (title === "") {
      setVolumeError("请填写卷名");
      return;
    }
    setCreatingVolume(true);
    setVolumeError(null);
    try {
      const res = await createOutlineNode({ type: "volume", title, parent_id: ROOT_NODE_ID });
      setVolumeId(res.id);
      setStartType("volume");
      await onReloadOutline();
      useUiStore.getState().showToast(`已新建卷《${title}》`);
    } catch (err) {
      setVolumeError(err instanceof ApiError ? err.message : "新建卷失败，请重试");
    } finally {
      setCreatingVolume(false);
    }
  }

  async function handleSubmit(e: FormEvent): Promise<void> {
    e.preventDefault();
    const trimmedName = name.trim();
    const missingName = trimmedName === "";
    const missingChapter = startType === "chapter" && chapterId === "";
    const missingVolume = startType === "volume" && volumeId === "";
    setNameError(missingName ? "请填写推演名称" : null);
    setChapterError(
      missingChapter
        ? startChapterOptions.length === 0
          ? "这本书还没有属于卷的章；可改用卷末起点"
          : "请选择起点章"
        : null,
    );
    setVolumeError(
      missingVolume
        ? volumeOptions.length === 0
          ? "请先新建第 1 卷"
          : "请选择起点卷"
        : null,
    );
    if (missingName || missingChapter || missingVolume) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      // `anchor` 必须显式带 `kind`，禁止裸 id（服务端按 kind 决定提升链与落点卷）
      const anchor: DeductionAnchor =
        startType === "chapter"
          ? { kind: "outline", chapter_id: chapterId }
          : { kind: "volume", volume_id: volumeId };
      const res = await createDeductionSession({ name: trimmedName, anchor });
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
            <p className={FIELD_LABEL_CLASS}>起点类型</p>
            <Segmented
              block
              value={startType}
              disabled={submitting}
              options={[
                { label: "章之后", value: "chapter" },
                { label: "卷末", value: "volume" },
              ]}
              onChange={(value) => {
                setStartType(value as "chapter" | "volume");
                setChapterError(null);
                setVolumeError(null);
              }}
            />
          </div>

          {startType === "chapter" ? (
            <div className={FIELD_CLASS}>
              <p className={FIELD_LABEL_CLASS}>起点章</p>
              {startChapterOptions.length === 0 ? (
                <>
                  <p className={CAPTION_CLASS}>这本书还没有属于卷的可见章；可改用「卷末」起点。</p>
                  {chapterError !== null && <FieldError>{chapterError}</FieldError>}
                </>
              ) : (
                <>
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
                  <p className={CAPTION_CLASS}>从这一章之后开始推演（只列属于卷的可见章）</p>
                </>
              )}
            </div>
          ) : (
            <div className={FIELD_CLASS}>
              <p className={FIELD_LABEL_CLASS}>起点卷</p>
              {volumeOptions.length === 0 ? (
                <>
                  <div className="flex gap-2">
                    <Input
                      value={volumeName}
                      maxLength={MAX_NODE_TITLE_CHARS}
                      disabled={submitting || creatingVolume}
                      aria-label="新卷名称"
                      onChange={(e) => {
                        setVolumeName(e.target.value);
                        setVolumeError(null);
                      }}
                    />
                    <Button
                      htmlType="button"
                      onClick={() => void handleCreateVolume()}
                      loading={creatingVolume}
                      disabled={submitting}
                    >
                      新建第 1 卷
                    </Button>
                  </div>
                  {volumeError !== null && <FieldError>{volumeError}</FieldError>}
                  <p className={CAPTION_CLASS}>这本书还没有卷；新建后从卷首开始推演。</p>
                </>
              ) : (
                <>
                  <Select
                    value={volumeId === "" ? undefined : volumeId}
                    options={volumeSelectOptions}
                    placeholder="选择起点卷"
                    disabled={submitting}
                    onChange={(value: string) => {
                      setVolumeId(value);
                      setVolumeError(null);
                    }}
                    aria-label="起点卷"
                  />
                  {volumeError !== null && <FieldError>{volumeError}</FieldError>}
                  <p className={CAPTION_CLASS}>从这一卷的卷末开始推演（空卷 = 卷首）。</p>
                </>
              )}
            </div>
          )}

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

// ============ 存为副大纲弹窗 ============

/**
 * 存为副大纲弹窗（DESIGN.md `deduction-page`「存为副大纲」）：名称输入（默认 = 推演名 + 轮次）
 * + 一句说明；确认后 `POST /deduction/drafts`（失败留框内可读）。
 */
function SaveAsDraftDialog({
  sessionName,
  roundCount,
  onOpenChange,
  onSubmit,
}: {
  sessionName: string;
  /** 末轮序号（服务端的轮次数，进默认名） */
  roundCount: number;
  onOpenChange: (open: boolean) => void;
  /** 创建（抛错 = 失败：留在框内展示） */
  onSubmit: (name: string) => Promise<void>;
}) {
  const [name, setName] = useState(() => defaultDraftName(sessionName, roundCount));
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent): Promise<void> {
    e.preventDefault();
    const trimmed = name.trim();
    if (trimmed === "") {
      setFieldError("请填写名称");
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    try {
      await onSubmit(trimmed);
      onOpenChange(false);
    } catch (err) {
      // 不吞错：404（推演 / 候选已不存在）/ 400（名称非法）与网络失败都留在框内可读
      setSubmitError(err instanceof ApiError ? err.message : "创建失败，请重试");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog
      open
      // 在途不可关（判定单源 = lib/confirm-dialog 的 canCloseConfirm）
      onOpenChange={(next) => {
        if (canCloseConfirm(submitting, next)) onOpenChange(false);
      }}
    >
      <DialogContent width="md">
        <DialogHeader>
          <DialogTitle>存为副大纲</DialogTitle>
        </DialogHeader>
        <form id="save-deduction-draft-form" onSubmit={handleSubmit} className="flex flex-col gap-4">
          <p className={CAPTION_CLASS}>
            会把从起点到当前选中候选的整条路径存为一份副大纲（之后与推演树脱钩，可单独编辑）。
          </p>
          <div className={FIELD_CLASS}>
            <p className={FIELD_LABEL_CLASS}>名称</p>
            <Input
              autoFocus
              value={name}
              maxLength={MAX_DEDUCTION_NAME_CHARS}
              disabled={submitting}
              onChange={(e) => {
                setName(e.target.value);
                setFieldError(null);
              }}
            />
            {fieldError !== null && <FieldError>{fieldError}</FieldError>}
          </div>
          {submitError !== null && <SaveError>{submitError}</SaveError>}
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

// ============ 推演工作台（session/:id） ============

/** 详情快照（本组件由壳按 `sessionId` 重挂，快照不会跨推演） */
interface DeductionDetailSnapshot {
  session: DeductionSession;
  rounds: DeductionRound[];
}

/** 生成失败的重试载荷：重试 = 拿同一份身份再发一次（不重新推导父候选） */
interface DeductionGenerationFailure {
  message: string;
  request: DeductionGenerationRequest;
}

/**
 * 推演工作台：页头（推演名 / `起点 · 第N章 章名` / 动作组）+ 面包屑 + 三列对照。
 *
 * 数据 = `GET /deduction/sessions/:id`（**一次拿整棵树**）；树的重建、当前展示轮次、起点文案
 * 全部走 `lib/deduction-path` 的纯函数——本组件只做渲染与动作接线。
 *
 * 生成 / 重跑 = `lib/deduction-generation`（`POST /chat` + `context.deduction`）：
 * 结果帧认领后**重拉整棵树**（新轮次 + 面包屑都在服务端事实源里，不在客户端拼），
 * 失败 / 中止只多一条错误条——**上一轮的三列不丢**（旧快照保留）。
 */
function SessionWorkbench({
  sessionId,
  leading,
  onMutated,
  onDeleted,
}: {
  sessionId: string;
  /** 标题行最左的 rail 展开钮（rail 收起时） */
  leading?: ReactNode;
  /** 生成 / 改名 / 删除成功（rail 的 `N 轮` 与名称跟着收敛） */
  onMutated: () => void;
  /** 推演已删除（壳据此回 `#/deduction`） */
  onDeleted: () => void;
}) {
  const outline = useProjectStore((s) => s.outline);
  const [snapshot, setSnapshot] = useState<DeductionDetailSnapshot | null>(null);
  const [failed, setFailed] = useState(false);
  const [tick, setTick] = useState(0);
  /** 回看的轮次 id；`null` = 末轮（回溯是页内导航：不进 URL、不持久化） */
  const [viewedRoundId, setViewedRoundId] = useState<string | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [generationFailure, setGenerationFailure] = useState<DeductionGenerationFailure | null>(
    null,
  );
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [paramsOpen, setParamsOpen] = useState(false);
  const [savingAsDraft, setSavingAsDraft] = useState(false);
  /**
   * 本轮参数（**下一轮**用的那份）：首轮 = `defaultDeductionParams()`，参数面板保存后覆盖。
   * 不写 localStorage（参数是轮次快照，属于数据不属于偏好）；已生成的轮次读各自的
   * `round.params`，不被这个状态回写。
   */
  const [params, setParams] = useState<DeductionParams>(() => defaultDeductionParams());
  /** 在途生成的中止函数（卸载时不再派发迟到帧） */
  const generationAbort = useRef<(() => void) | null>(null);
  /** 故事前提 / 开篇章数的种子只对每个推演做一次（之后保留用户改过的参数） */
  const paramsSeeded = useRef<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await getDeductionSession(sessionId);
      setSnapshot({ session: res.session, rounds: res.rounds });
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [sessionId]);

  // 首拉 / 刷新信号（MainToolbar 刷新、AI 提案写库）都走同一条：一次拿整棵树
  useEffect(() => {
    void load();
  }, [load, tick]);
  useDataRefresh(() => setTick((t) => t + 1));

  // 卸载：中止在途生成（一次性生成：不等它的迟到帧）
  useEffect(() => {
    return () => {
      generationAbort.current?.();
      generationAbort.current = null;
    };
  }, []);

  const session = snapshot?.session ?? null;
  const path = useMemo(() => buildDeductionPath(snapshot?.rounds ?? []), [snapshot]);
  const viewedLevel = viewedPathLevel(path, viewedRoundId);
  /** 当前展示的就是末轮（只有末轮才有「选这条」/「重跑」） */
  const atLeaf = viewedLevel !== null && viewedLevel.round.id === path.leafRoundId;
  const leafLevel = path.levels[path.levels.length - 1];
  /** 故事前提唯一判据（shared）：根轮 + 卷锚点 + 该卷无可见章 */
  const openingPremise = useMemo(
    () => deductionPremiseApplies(outline, session?.anchor ?? null, null),
    [outline, session],
  );
  /**
   * 空卷根轮的参数种子：没有轮次 → 章数抬到 `DEDUCTION_OPENING_CHAPTER_COUNT`（前三章开篇）；
   * 已有根轮 → 预填那一轮已存的参数（含故事前提）。每个推演只做一次，之后不覆盖用户的编辑。
   */
  useEffect(() => {
    // 等大纲也到了再判定：session 可能先于 outline 加载，提前落 seed 会永久错过「空卷」判定
    if (session === null || outline === null || paramsSeeded.current === session.id) return;
    paramsSeeded.current = session.id;
    if (!openingPremise) return;
    const rootRound = path.levels.find((level) => level.round.parentCandidateId === null)?.round;
    setParams(
      rootRound?.params ?? {
        ...defaultDeductionParams(),
        chapter_count: DEDUCTION_OPENING_CHAPTER_COUNT,
      },
    );
  }, [session, outline, openingPremise, path]);
  const anchorMeta = useMemo(
    () => (session === null ? null : deductionAnchorMeta(session.anchor, outline)),
    [session, outline],
  );
  const elapsedLabel = longTaskElapsedLabel(useElapsedSeconds(generating));

  /** 发起一轮生成（`request` 即服务端要的 `context.deduction` 身份 + 本轮参数） */
  const startGeneration = useCallback(
    (request: DeductionGenerationRequest) => {
      if (generationAbort.current !== null) return; // 单在途流（与聊天共用服务端单流锁）
      setGenerating(true);
      setGenerationFailure(null);
      generationAbort.current = startDeductionGeneration(request, {
        onSubmitted: () => {
          // 服务端已写库：视图落回末轮并重拉整棵树；**生成态等到流结束才解除**
          // （服务端单在途流锁在流关闭前后一直持有，提前放开会让下一次点击吃 409 CHAT_BUSY）
          setViewedRoundId(null);
          void load();
          onMutated();
        },
        onFailed: (message) => {
          generationAbort.current = null;
          setGenerating(false);
          setGenerationFailure({ message, request });
        },
        onEnd: () => {
          generationAbort.current = null;
          setGenerating(false);
        },
      });
    },
    [load, onMutated],
  );

  const handleGenerate = () => {
    const leaf = path.levels[path.levels.length - 1];
    if (leaf === undefined) {
      // 还没有轮次：从起点生成根轮（不带 parent_candidate_id）
      startGeneration({ sessionId, params });
      return;
    }
    if (leaf.selected === null) {
      useUiStore.getState().showToast("先选一条候选，再生成下一轮", "error");
      return;
    }
    startGeneration({ sessionId, parentCandidateId: leaf.selected.id, params: withoutDeductionPremise(params) });
  };

  const handleRerun = () => {
    const leaf = path.levels[path.levels.length - 1];
    if (leaf === undefined) return;
    // 根轮重跑保留故事前提；子轮重跑与普通子轮生成同口径去掉
    const rerunParams = leaf.round.parentCandidateId === null ? params : withoutDeductionPremise(params);
    startGeneration({
      sessionId,
      params: rerunParams,
      replaceRoundId: leaf.round.id,
      // 重跑 = 同一父候选再生成一次（根轮没有父候选）
      ...(leaf.round.parentCandidateId === null
        ? {}
        : { parentCandidateId: leaf.round.parentCandidateId }),
    });
  };

  const handleSelect = async (roundId: string, candidateId: string) => {
    if (selecting) return;
    setSelecting(true);
    try {
      const res = await selectDeductionCandidate(sessionId, {
        round_id: roundId,
        candidate_id: candidateId,
      });
      // 就地更新（不重拉整棵树）：只改这一轮的选中，面包屑末级文案随之收敛
      setSnapshot((prev) =>
        prev === null
          ? prev
          : {
              ...prev,
              rounds: prev.rounds.map((round) =>
                round.id === res.round.id
                  ? { ...round, selectedCandidateId: res.round.selectedCandidateId }
                  : round,
              ),
            },
      );
    } catch (err) {
      useUiStore
        .getState()
        .showToast(err instanceof ApiError ? err.message : "选中失败，请重试", "error");
    } finally {
      setSelecting(false);
    }
  };

  /** 生成 / 生成态与起点破损共用同一条禁用判据（详情未到也不能发：那会凭空建根轮） */
  const editBlocked = session === null || generating || anchorMeta?.broken === true;
  /** 改名 / 删除只受「详情未到 + 生成中」阻断（与起点破损无关） */
  const editBusy = session === null || generating;
  /** 下一步是否有根轮可用（无轮次 / 叶子轮没有父候选）——故事前提只在这时显示 */
  const leafIsRoot = leafLevel === undefined || leafLevel.round.parentCandidateId === null;
  const premiseApplicable = openingPremise && leafIsRoot;
  const premiseMissing = premiseApplicable && (params.premise?.trim() ?? "") === "";
  /** 首次生成（还没有轮次）缺前提时禁用；已有根轮的「生成下一轮」不受影响（那是子轮） */
  const generateBlocked = editBlocked || (leafLevel === undefined && premiseMissing);
  /** 根轮重跑缺前提时禁用；非根轮重跑不受影响 */
  const rerunBlocked =
    editBlocked || (leafLevel !== undefined && leafLevel.round.parentCandidateId === null && premiseMissing);
  const meta = (
    <>
      <span
        className={cn(
          "min-w-0 truncate text-xs",
          anchorMeta?.broken === true ? "text-error-text" : "text-muted-foreground",
        )}
      >
        {anchorMeta?.text ?? ""}
      </span>
      {generating && (
        <span className={cn(CAPTION_CLASS, "ml-auto shrink-0 whitespace-nowrap tabular-nums")}>
          AI 正在推演…{elapsedLabel === null ? "" : ` · ${elapsedLabel}`}
        </span>
      )}
    </>
  );

  /** 末轮选中的候选（存为副大纲 = 把「起点到它」的整条路径冻结；没选就无路径可存） */
  const leafCandidateId = leafLevel?.selected?.id ?? null;
  /** 存为副大纲的禁用理由（`null` = 可点）；按钮 `title` 直接给这句（判定单源 = lib/deduction-draft） */
  const saveDraftBlockedReason = saveAsDraftBlockedReason({
    sessionLoaded: session !== null,
    generating,
    leafCandidateId,
  });

  const actions = (
    <>
      <Button
        color="default"
        variant="text"
        size="small"
        disabled={editBusy}
        icon={<SlidersOutlined />}
        title="本轮参数"
        aria-label="参数"
        onClick={() => setParamsOpen(true)}
      />
      <Button
        color="default"
        variant="text"
        size="small"
        disabled={editBusy}
        icon={<EditOutlined />}
        title="重命名"
        aria-label="重命名"
        onClick={() => setRenaming(true)}
      />
      <Button
        color="default"
        variant="text"
        size="small"
        disabled={editBusy}
        icon={<DeleteOutlined />}
        title="删除推演"
        aria-label="删除推演"
        onClick={() => setDeleting(true)}
      />
      <Button
        color="default"
        variant="text"
        size="small"
        disabled={saveDraftBlockedReason !== null}
        icon={<SaveOutlined />}
        title={saveDraftBlockedReason ?? "存为副大纲"}
        aria-label="存为副大纲"
        onClick={() => setSavingAsDraft(true)}
      />
      {atLeaf && (
        <Button
          color="default"
          variant="text"
          size="small"
          disabled={rerunBlocked}
          icon={<ReloadOutlined />}
          title={
            premiseMissing && leafLevel !== undefined && leafLevel.round.parentCandidateId === null
              ? "先填写故事前提"
              : "按当前参数重新生成本轮三条"
          }
          aria-label="重跑本轮"
          onClick={handleRerun}
        />
      )}
      <Button
        type="primary"
        size="small"
        disabled={generateBlocked}
        icon={<ThunderboltOutlined />}
        title={
          leafLevel === undefined && premiseMissing
            ? "先填写故事前提"
            : anchorMeta?.broken === true
              ? "起点已失效，不能再生成"
              : "生成下一轮"
        }
        aria-label="生成下一轮"
        onClick={handleGenerate}
      />
    </>
  );

  return (
    <>
      <PanelHeader
        title={
          session === null ? (
            <span className={cn(skeletonClass, "block h-4 w-32")} />
          ) : (
            session.name
          )
        }
        leading={leading}
        meta={meta}
        actions={actions}
        className="-mx-6"
        insetClassName="px-6"
      />
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
        {failed && (
          <ErrorBanner message="推演详情加载失败" onRetry={() => setTick((t) => t + 1)} />
        )}
        {generationFailure !== null && (
          <ErrorBanner
            message={generationFailure.message}
            onRetry={() => startGeneration(generationFailure.request)}
          />
        )}
        {session !== null && premiseMissing && (
          <div className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-muted px-3 py-2">
            <p className={cn(CAPTION_CLASS, "min-w-0 flex-1 text-pretty")}>
              这本书还没有正文；先填写故事前提，AI 才能按它生成开篇。
            </p>
            <Button size="small" type="primary" onClick={() => setParamsOpen(true)}>
              填写故事前提
            </Button>
          </div>
        )}
        {session === null ? (
          failed ? null : (
            <div className="grid gap-3 md:grid-cols-3">
              {Array.from({ length: 3 }, (_, i) => (
                <div key={i} className={cn(skeletonClass, "h-40")} />
              ))}
            </div>
          )
        ) : path.levels.length === 0 ? (
          <EmptyState padding="sm">
            {premiseMissing ? "先填写故事前提，再生成开篇" : "还没有轮次，点右上「生成下一轮」开始推演"}
          </EmptyState>
        ) : (
          <>
            <DeductionBreadcrumb
              path={path}
              currentRoundId={viewedLevel?.round.id ?? ""}
              onSelectRound={setViewedRoundId}
            />
            {viewedLevel !== null && (
              <DeductionColumns
                round={viewedLevel.round}
                selecting={selecting}
                // 历史轮只读：不传 onSelect ⇒ 列底不渲染「选这条」
                onSelect={
                  atLeaf
                    ? (candidateId) => void handleSelect(viewedLevel.round.id, candidateId)
                    : undefined
                }
              />
            )}
          </>
        )}
      </div>

      {renaming && session !== null && (
        <DeductionRenameDialog
          // 换推演重挂：不留上一个名称的草稿
          key={session.id}
          title="重命名推演"
          initialName={session.name}
          onOpenChange={setRenaming}
          onSubmit={async (name) => {
            const res = await renameDeductionSession(session.id, name);
            // 就地更新标题（不重拉整棵树），rail 的名称由 onMutated 收敛
            setSnapshot((prev) => (prev === null ? prev : { ...prev, session: res.session }));
            useUiStore.getState().showToast("已重命名");
            onMutated();
          }}
        />
      )}

      {paramsOpen && (
        <DeductionParamsDialog
          onOpenChange={setParamsOpen}
          // 参数面板只改**下一轮**的参数（已生成的轮次读各自的 round.params，不回写）
          initial={params}
          premiseApplicable={premiseApplicable}
          onSave={async (next) => {
            setParams(next);
            useUiStore.getState().showToast("已保存本轮参数");
          }}
        />
      )}

      {savingAsDraft && session !== null && leafCandidateId !== null && (
        <SaveAsDraftDialog
          sessionName={session.name}
          roundCount={session.roundCount}
          onOpenChange={setSavingAsDraft}
          onSubmit={async (name) => {
            const res = await createDeductionDraft({
              session_id: sessionId,
              candidate_id: leafCandidateId,
              name,
            });
            useUiStore.getState().showToast("已存为副大纲");
            onMutated();
            navigate(rowPath("draft", res.draft.id));
          }}
        />
      )}

      {deleting && (
        <ConfirmDialog
          title="删除推演"
          description={`删除「${session?.name ?? ""}」？推演的整棵树（含未选的候选）会一并物理删除，不可恢复；已存的副大纲不受影响。`}
          confirmLabel="删除"
          danger
          onConfirm={async () => {
            await deleteDeductionSession(sessionId);
            useUiStore.getState().showToast("已删除推演");
            onMutated();
            onDeleted();
          }}
          onClose={() => setDeleting(false)}
        />
      )}
    </>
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
  // 起点候选要读大纲：本页自己按需拉一次（树已在 store 时 store 早退，不多发请求）；
  // 新建第 1 卷成功后用 `reloadOutline` 把新卷拉进 store（弹窗 Select 与页头都靠它）
  const { reload: reloadOutline } = useOutlineLoader({ withMetadata: false });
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

  /** 起点章候选：只列**属于卷**的可见章（存量直挂 root 的章不列）；章号 = `numberOutline` 派生 */
  const startChapterOptions = useMemo(
    () => volumeChapterOptions(outline).map((option) => ({ value: option.id, label: option.label })),
    [outline],
  );
  /** 起点卷候选：只列顶层可见卷（空卷 = 卷首；根级章不产生卷） */
  const volumeOptions = useMemo(() => visibleVolumeOptions(outline), [outline]);
  /** 大纲里出现可见卷或可见章 ⇒ 筹备讨论的生命周期结束（焦点撤销；关闭小条由 FocusBar 自己清） */
  const hasVisibleOutlineContent = useMemo(
    () => volumeOptions.length > 0 || numberOutline(outline).chapterRows.length > 0,
    [outline, volumeOptions],
  );
  useEffect(() => {
    if (!hasVisibleOutlineContent) return;
    const chat = useChatStore.getState();
    if (chat.focusContext?.deduction_prep === true) chat.clearFocusContext();
  }, [hasVisibleOutlineContent]);
  // 离开推演页：筹备焦点不跨页残留（页面卸载即撤销；不是壳的离开守卫）
  useEffect(() => {
    return () => {
      const chat = useChatStore.getState();
      if (chat.focusContext?.deduction_prep === true) chat.clearFocusContext();
    };
  }, []);

  /** 零大纲空态：先和 AI 讨论开篇（普通聊天会话，进聊天列表；不写推演三表） */
  function startOpeningDiscussion(): void {
    useChatStore.getState().setFocusContext({ deduction_prep: true });
    useUiStore.getState().requestOpenChat();
  }

  const noProject = config === null && !configLoading;
  /**
   * 空书 onboarding：没有推演 / 副大纲、且没有任何可见卷（即使有存量直挂 root 的章也算空书——
   * 没有落点卷，提升不了）。大纲未加载完成不抢先给空态，避免闪一下再消失。
   */
  const showOnboarding =
    outline !== null &&
    sessions !== null &&
    drafts !== null &&
    sessions.length === 0 &&
    drafts.length === 0 &&
    volumeOptions.length === 0;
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

  /** 工作台内容：空态 / 推演工作台 / 副大纲详情（后续卡） */
  let workbench: ReactNode;
  if (noProject) {
    workbench = (
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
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
      </div>
    );
  } else if (!hasSelection) {
    workbench = showOnboarding ? (
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <EmptyState
          padding="sm"
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button onClick={startOpeningDiscussion}>先和 AI 讨论开篇</Button>
              <Button type="primary" onClick={() => setCreating(true)}>
                从第 1 卷开始推演
              </Button>
            </div>
          }
        >
          <p className="text-sm font-medium text-foreground">还没有可推演的起点</p>
          <p className={cn(CAPTION_CLASS, "mt-1")}>
            推演需要从某一卷的卷末（或某一章之后）开始；这本书还没有卷。先建第 1 卷，再开始推演。
          </p>
        </EmptyState>
      </div>
    ) : (
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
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
      </div>
    );
  } else if (sessionId !== undefined) {
    workbench = (
      <SessionWorkbench
        // 换推演重挂：回看位置 / 生成态 / 弹窗一律不跨推演
        key={sessionId}
        sessionId={sessionId}
        // 工作台页头承载 rail 展开钮（外端锚定：最左可见列的最左端）
        leading={railCollapsed ? railToggle : undefined}
        onMutated={() => setTick((t) => t + 1)}
        onDeleted={() => navigate("/deduction")}
      />
    );
  } else {
    // 走到这里 = 有选中且不是推演（即 `draft/:id`）：`hasSelection` 保证 `draftId` 有值
    workbench = (
      <DeductionDraftDetail
        // 换副大纲重挂：表单 / 弹窗一律不跨副大纲
        key={draftId}
        draftId={draftId ?? ""}
        // 锚点 = 上游副大纲时，页头要它的名字（rail 列表里找；没拉到时只显示类型）
        availableDrafts={drafts ?? []}
        leading={railCollapsed ? railToggle : undefined}
        onMutated={() => setTick((t) => t + 1)}
        onDeleted={() => navigate("/deduction")}
      />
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
          {/* 窄屏「剧情推演」返回条（32px，滚动区之外；本页无草稿源 ⇒ 暂无未保存守卫） */}
          {!isDesktop && hasSelection && (
            <a
              href="#/deduction"
              className="flex h-8 shrink-0 items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground"
            >
              <ArrowLeftOutlined className="text-xs" />
              剧情推演
            </a>
          )}
          {/* rail 收起后的展开入口：推演工作台在页头 `leading`，其余形态（空态 / 副大纲）在此行 */}
          {isDesktop && railCollapsed && sessionId === undefined && (
            <div className="flex h-8 shrink-0 items-center">{railToggle}</div>
          )}
          {workbench}
        </div>
      )}

      {creating && (
        <CreateDeductionDialog
          startChapterOptions={startChapterOptions}
          volumeOptions={volumeOptions}
          onReloadOutline={reloadOutline}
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