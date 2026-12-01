// 推演参数面板（DESIGN.md `deduction-page`「参数面板」）：受控 `Dialog`，四段分组
//   ① 故事前提（仅「卷起点 + 该卷暂无可见章 + 根轮」显示；`TextArea`）
//   ② 本轮章数（`Segmented`，档位派生自 shared 常量）
//   ③ 目标 / 必含要素 / 禁忌（目标与禁忌 = 自由文本；必含要素 = 实体多选）
//   ④ 冲突强度 / 结构功能（`Segmented`，枚举复用 `CHAPTER_TENSIONS` / `CHAPTER_FUNCTIONS`）+ 三格走向标签
//
// 保存后作为**下一轮**的参数（页面状态），不回写已生成的轮次——参数随轮落档在服务端
// （`DeductionRound.params` 是那轮的快照），本面板只影响下一次生成。
//
// 分层（同 `export-book-dialog` 先例）：portal 在 SSR 渲染不出来 ⇒ 内容体 `DeductionParamsFormBody`
// 单独导出供 `renderToString` 走查；容器 `DeductionParamsDialog` 负责弹窗外壳、实体候选拉取、
// 在途态与关框闸门。
//
// 必含要素的候选数据源 = `GET /api/v1/entity/:type`（7 类实体各一次，`MAX_ENTITY_LIST_LIMIT` 取满：
// 候选要全，静默截断到默认条数会让作者找不到要写的那个实体）。没有跨类型的实体聚合端点，
// 也不新增——7 个只读 GET 是既有端点组合。
import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Button, Input, Segmented, Select } from "antd";
import {
  ENTITY_TYPE_LABELS,
  ENTITY_TYPES,
  MAX_DEDUCTION_FORBIDDEN_CHARS,
  MAX_DEDUCTION_LABEL_CHARS,
  MAX_DEDUCTION_PREMISE_CHARS,
  MAX_ENTITY_LIST_LIMIT,
} from "@whispering233/ai-editor-shared";
import type {
  DeductionEntityRef,
  DeductionParams,
  EntityType,
} from "@whispering233/ai-editor-shared";
import { canCloseConfirm } from "@/lib/confirm-dialog";
import { listEntities } from "@/lib/api";
import {
  DEDUCTION_FUNCTION_OPTIONS,
  DEDUCTION_LABEL_SLOT_COUNT,
  DEDUCTION_TENSION_OPTIONS,
  deductionChapterCountOptions,
  deductionParamsForm,
  deductionParamsFromForm,
  entityRefKey,
  entityRefsFromKeys,
  functionFromSegmentValue,
  tensionFromSegmentValue,
  type DeductionParamsForm,
} from "@/lib/deduction-params";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ErrorBanner } from "@/components/ui/error-banner";
import { PageDivider } from "@/components/ui/page-header";
import { SaveError } from "@/components/ui/save-error";
import { cn } from "@/lib/utils";

/** 字段块（标签 + 控件 + 提示；间距由容器 gap 给） */
const FIELD_CLASS = "flex flex-col gap-1";
/** 字段标签 */
const FIELD_LABEL_CLASS = "text-sm font-medium text-foreground";
/** 提示行（caption 档，`caption-text` 契约） */
const CAPTION_CLASS = "text-xs text-muted-foreground";

/** 章数档位（模块级常量：每次渲染重建数组会让 Segmented 白算一遍）；标签带单位，值仍是数字 */
const CHAPTER_COUNT_OPTIONS = deductionChapterCountOptions().map((count) => ({
  value: count,
  label: `${count} 章`,
}));

/**
 * 关框闸门（在途 `submitting` 时不可关）：判定单源 = `lib/confirm-dialog` 的 `canCloseConfirm`，
 * 本导出只是让「参数面板在途不可关」这条契约可被单独断言。
 */
export function canCloseParamsDialog(submitting: boolean, next: boolean): boolean {
  return canCloseConfirm(submitting, next);
}

/** 一组候选实体（按类型分组：`label` = 类型中文名） */
interface EntityOptionGroup {
  label: string;
  options: { value: string; label: string }[];
}

/** 实体候选的加载态（`refs` 同时是「键 → 引用」的反解表） */
interface EntityCandidates {
  status: "loading" | "ready" | "failed";
  groups: EntityOptionGroup[];
  refs: DeductionEntityRef[];
}

const NO_CANDIDATES: EntityCandidates = { status: "loading", groups: [], refs: [] };

/**
 * 拉全部实体候选（7 类各一次）。**不因失败禁用面板**：其余参数照样能填，只把必含要素标成不可选。
 */
function useEntityCandidates(enabled: boolean, reloadToken: number): EntityCandidates {
  const [candidates, setCandidates] = useState<EntityCandidates>(NO_CANDIDATES);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    setCandidates((prev) => ({ ...prev, status: "loading" }));
    Promise.all(
      ENTITY_TYPES.map((type) =>
        listEntities(type, { limit: MAX_ENTITY_LIST_LIMIT }).then((res) => ({ type, items: res.items })),
      ),
    )
      .then((perType) => {
        if (cancelled) return;
        const groups: EntityOptionGroup[] = [];
        const refs: DeductionEntityRef[] = [];
        for (const { type, items } of perType) {
          if (items.length === 0) continue;
          groups.push({
            label: ENTITY_TYPE_LABELS[type],
            options: items.map((item) => ({ value: entityRefKey({ type, id: item.id }), label: item.name })),
          });
          for (const item of items) refs.push({ type, id: item.id });
        }
        setCandidates({ status: "ready", groups, refs });
      })
      .catch(() => {
        if (!cancelled) setCandidates({ status: "failed", groups: [], refs: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, reloadToken]);
  return candidates;
}

export interface DeductionParamsFormBodyProps {
  form: DeductionParamsForm;
  /** 故事前提字段是否适用（根轮 + 卷锚点 + 该卷无可见章；判定单源 = shared `deductionPremiseApplies`） */
  premiseApplicable?: boolean;
  onChange: (next: DeductionParamsForm) => void;
  /** 实体候选（`ready` 之外都禁用必含要素的多选） */
  candidates: EntityCandidates;
  onRetryCandidates: () => void;
  /** 在途（保存中）：控件与两个按钮全禁用 */
  submitting: boolean;
  /** 提交失败的整句说明（落页脚上方，不丢已填内容） */
  submitError: string | null;
  onSubmit: () => void;
  onCancel: () => void;
}

/** 参数面板内容体（不含弹窗外壳：portal 在 SSR 里渲染不出来） */
export function DeductionParamsFormBody({
  form,
  premiseApplicable = false,
  onChange,
  candidates,
  onRetryCandidates,
  submitting,
  submitError,
  onSubmit,
  onCancel,
}: DeductionParamsFormBodyProps) {
  /** 已知引用 = 表单里已有的 ∪ 候选里的（实体已删的旧引用也要能显示 / 取消） */
  const knownRefs = [...form.mustInclude, ...candidates.refs];
  const selectedKeys = form.mustInclude.map(entityRefKey);
  /** 已选但候选里没有（实体已删 / 不在前 N 条）：补一条只读选项，免得 Select 显示裸键 */
  const orphanOptions = form.mustInclude
    .filter((ref) => !candidates.refs.some((known) => entityRefKey(known) === entityRefKey(ref)))
    .map((ref) => ({
      value: entityRefKey(ref),
      label: `${ENTITY_TYPE_LABELS[ref.type]}（已不在列表中）`,
    }));
  const selectOptions =
    orphanOptions.length === 0
      ? candidates.groups
      : [...candidates.groups, { label: "已选但不在列表中", options: orphanOptions }];

  function handleSubmit(e: FormEvent): void {
    e.preventDefault();
    onSubmit();
  }

  return (
    <form id="deduction-params-form" onSubmit={handleSubmit} className="flex flex-col gap-4">
      {/* ① 故事前提（仅空卷第 1 卷根轮） */}
      {premiseApplicable && (
        <div className={FIELD_CLASS}>
          <p className={FIELD_LABEL_CLASS}>故事前提</p>
          <Input.TextArea
            value={form.premise}
            maxLength={MAX_DEDUCTION_PREMISE_CHARS}
            disabled={submitting}
            rows={3}
            placeholder="一句话说清这本书从哪开始：谁、在什么处境、想要什么"
            onChange={(e) => onChange({ ...form, premise: e.target.value })}
            aria-label="故事前提"
          />
          <p className={CAPTION_CLASS}>这本书还没有正文；先写一句前提，AI 才能按它开篇</p>
        </div>
      )}

      {/* ② 本轮章数 */}
      <div className={FIELD_CLASS}>
        <p className={FIELD_LABEL_CLASS}>本轮章数</p>
        <Segmented<number>
          options={CHAPTER_COUNT_OPTIONS}
          value={form.chapterCount}
          disabled={submitting}
          onChange={(value) => onChange({ ...form, chapterCount: value })}
          aria-label="本轮章数"
        />
        <p className={CAPTION_CLASS}>每条候选最多这么多章</p>
      </div>

      <PageDivider />

      {/* ② 目标 / 必含要素 / 禁忌 */}
      <div className={FIELD_CLASS}>
        <p className={FIELD_LABEL_CLASS}>本轮目标</p>
        <Input
          value={form.goal}
          disabled={submitting}
          placeholder="留空 = 由 AI 自定"
          onChange={(e) => onChange({ ...form, goal: e.target.value })}
        />
      </div>

      <div className={FIELD_CLASS}>
        <p className={FIELD_LABEL_CLASS}>必含要素</p>
        <Select<string[]>
          mode="multiple"
          allowClear
          optionFilterProp="label"
          value={selectedKeys}
          options={selectOptions}
          disabled={submitting || candidates.status !== "ready"}
          placeholder="留空 = 不约束"
          onChange={(keys) =>
            onChange({ ...form, mustInclude: entityRefsFromKeys(keys, knownRefs) })
          }
          aria-label="必含要素"
        />
        {candidates.status === "failed" ? (
          <ErrorBanner
            message="实体列表加载失败，必含要素暂不可选"
            onRetry={onRetryCandidates}
            className="mt-1"
          />
        ) : (
          <p className={CAPTION_CLASS}>这几样东西必须在这一轮里出现</p>
        )}
      </div>

      <div className={FIELD_CLASS}>
        <p className={FIELD_LABEL_CLASS}>禁忌</p>
        <Input
          value={form.forbidden}
          maxLength={MAX_DEDUCTION_FORBIDDEN_CHARS}
          disabled={submitting}
          placeholder="留空 = 不约束，如：不要用失忆梗"
          onChange={(e) => onChange({ ...form, forbidden: e.target.value })}
        />
      </div>

      <PageDivider />

      {/* ③ 冲突强度 / 结构功能 + 三格走向标签 */}
      <div className={FIELD_CLASS}>
        <p className={FIELD_LABEL_CLASS}>冲突强度</p>
        <Segmented<string>
          options={[...DEDUCTION_TENSION_OPTIONS]}
          value={form.tension ?? ""}
          disabled={submitting}
          onChange={(value) => onChange({ ...form, tension: tensionFromSegmentValue(value) })}
          aria-label="冲突强度"
        />
      </div>

      <div className={FIELD_CLASS}>
        <p className={FIELD_LABEL_CLASS}>结构功能</p>
        <Segmented<string>
          options={[...DEDUCTION_FUNCTION_OPTIONS]}
          value={form.function ?? ""}
          disabled={submitting}
          onChange={(value) => onChange({ ...form, function: functionFromSegmentValue(value) })}
          aria-label="结构功能"
        />
      </div>

      <div className={FIELD_CLASS}>
        <p className={FIELD_LABEL_CLASS}>走向标签（三条候选各一格）</p>
        <div className="grid gap-2 sm:grid-cols-3">
          {Array.from({ length: DEDUCTION_LABEL_SLOT_COUNT }, (_, index) => (
            <Input
              key={index}
              value={form.labels[index] ?? ""}
              maxLength={MAX_DEDUCTION_LABEL_CHARS}
              disabled={submitting}
              placeholder={`第${index + 1}格（留空 = 自定）`}
              onChange={(e) => {
                const labels = [...form.labels];
                labels[index] = e.target.value;
                onChange({ ...form, labels });
              }}
              aria-label={`第${index + 1}格走向标签`}
            />
          ))}
        </div>
        <p className={cn(CAPTION_CLASS, "text-pretty")}>
          留空的那格由 AI 自定；填了的必须遵守（只改一格再重跑本轮，就是混合标签）。
        </p>
      </div>

      {submitError !== null && <SaveError>{submitError}</SaveError>}

      <DialogFooter>
        <Button onClick={onCancel} disabled={submitting}>
          取消
        </Button>
        <Button type="primary" htmlType="submit" loading={submitting}>
          保存
        </Button>
      </DialogFooter>
    </form>
  );
}

export interface DeductionParamsDialogProps {
  /** 预填参数（页面状态：首轮 = 默认值，之后 = 上次保存的面板值） */
  initial: DeductionParams;
  /** 故事前提字段是否适用（根轮 + 卷锚点 + 该卷无可见章） */
  premiseApplicable: boolean;
  onOpenChange: (open: boolean) => void;
  /** 提交（抛错 = 失败：留在框内显示错误，不关框；K10 的重跑把生成请求挂在这里） */
  onSave: (params: DeductionParams) => Promise<void>;
}

/** 参数面板容器：弹窗外壳 + 表单状态 + 实体候选 + 在途闸门 */
export function DeductionParamsDialog({
  initial,
  premiseApplicable,
  onOpenChange,
  onSave,
}: DeductionParamsDialogProps) {
  const [form, setForm] = useState<DeductionParamsForm>(() => deductionParamsForm(initial));
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const candidates = useEntityCandidates(true, reloadToken);

  const handleSave = useCallback(async () => {
    if (submitting) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      await onSave(deductionParamsFromForm(form));
      onOpenChange(false);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "保存失败，请重试");
    } finally {
      setSubmitting(false);
    }
  }, [form, onOpenChange, onSave, submitting]);

  return (
    <Dialog
      open
      // 在途不可关：Esc / 遮罩 / 关闭钮都不生效（判定单源 = lib/confirm-dialog 的 canCloseConfirm）
      onOpenChange={(next) => {
        if (canCloseParamsDialog(submitting, next)) onOpenChange(false);
      }}
    >
      <DialogContent width="xl">
        <DialogHeader>
          <DialogTitle>本轮参数</DialogTitle>
        </DialogHeader>
        <DeductionParamsFormBody
          form={form}
          premiseApplicable={premiseApplicable}
          onChange={setForm}
          candidates={candidates}
          onRetryCandidates={() => setReloadToken((token) => token + 1)}
          submitting={submitting}
          submitError={submitError}
          onSubmit={() => void handleSave()}
          onCancel={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

/** 实体类型（导出给测试断言候选分组顺序 = `ENTITY_TYPES` 声明序） */
export type DeductionEntityType = EntityType;