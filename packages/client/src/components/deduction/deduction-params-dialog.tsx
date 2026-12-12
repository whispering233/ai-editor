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
import type { DeductionEntityRef, DeductionParams } from "@whispering233/ai-editor-shared";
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

const FIELD_CLASS = "flex flex-col gap-1";
const FIELD_LABEL_CLASS = "text-sm font-medium text-foreground";
const CAPTION_CLASS = "text-xs text-muted-foreground";

const CHAPTER_COUNT_OPTIONS = deductionChapterCountOptions().map((count) => ({
  value: count,
  label: `${count} 章`,
}));

export function canCloseParamsDialog(submitting: boolean, next: boolean): boolean {
  return canCloseConfirm(submitting, next);
}

interface EntityOptionGroup {
  label: string;
  options: { value: string; label: string }[];
}

interface EntityCandidates {
  status: "loading" | "ready" | "failed";
  groups: EntityOptionGroup[];
  refs: DeductionEntityRef[];
}

const NO_CANDIDATES: EntityCandidates = { status: "loading", groups: [], refs: [] };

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
  premiseApplicable?: boolean;
  onChange: (next: DeductionParamsForm) => void;
  candidates: EntityCandidates;
  onRetryCandidates: () => void;
  submitting: boolean;
  submitError: string | null;
  onSubmit: () => void;
  onCancel: () => void;
}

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
  const knownRefs = [...form.mustInclude, ...candidates.refs];
  const selectedKeys = form.mustInclude.map(entityRefKey);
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
  initial: DeductionParams;
  premiseApplicable: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (params: DeductionParams) => Promise<void>;
}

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
