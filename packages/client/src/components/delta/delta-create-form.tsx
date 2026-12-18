import { useEffect, useState } from "react";
import { Button, Input, Select } from "antd";
import { useCancellableEffect } from "../../hooks/use-cancellable-effect";
import type { DeltaOp, EntitySummary, EntityType } from "@whispering233/ai-editor-shared";
import {
  ApiError,
  CLIENT_NETWORK_ERROR,
  createDelta,
  getEntityDetail,
  listEntities,
} from "../../lib/api";
import { loadErrorText } from "../../lib/error-messages";
import {
  DELTA_TARGET_TYPE_OPTIONS,
  buildDeltaChange,
  deltaFieldCurrentValue,
  entityDeltaFieldOptions,
  inferOpOptions,
  isArrayField,
  isNumericField,
  isSetOnlyField,
} from "../../lib/delta-create";
import { formatDeltaValue, targetTypeLabel } from "../../lib/delta";
import { useUiStore } from "../../stores/ui";
import { SaveError } from "@/components/ui/save-error";

const OP_OPTION_LABEL: Record<DeltaOp, string> = {
  set: "设为",
  update: "更新",
  add: "追加",
  remove: "移除",
};

function DeltaTargetPicker({
  targetType,
  targetId,
  entityType,
  entityList,
  entityListError,
  onRetry,
  onSelectTarget,
}: {
  targetType: string;
  targetId: string;
  entityType: EntityType;
  entityList: EntitySummary[] | null;
  entityListError: string | null;
  onRetry: () => void;
  onSelectTarget: (value: string) => void;
}) {
  if (targetType === "") {
    return <p className="py-1 text-xs text-muted-foreground">请先选择目标类型</p>;
  }
  if (entityListError !== null) {
    return (
      <div className="flex items-center gap-2 text-xs text-error-text">
        <span>{loadErrorText(entityListError, "实体列表加载失败")}</span>
        <Button size="small" onClick={onRetry}>
          重试
        </Button>
      </div>
    );
  }
  if (entityList === null) {
    return <p className="py-1 text-xs text-muted-foreground">加载中…</p>;
  }
  if (entityList.length === 0) {
    return (
      <p className="py-1 text-xs text-muted-foreground">
        暂无{targetTypeLabelOf(entityType)}
      </p>
    );
  }
  return (
    <Select
      className="w-full"
      value={targetId}
      onChange={(value) => onSelectTarget(value)}
      aria-label="目标实体"
      options={[
        { value: "", label: `请选择${targetTypeLabelOf(entityType)}` },
        ...entityList.map((e) => ({ value: e.id, label: e.name })),
      ]}
    />
  );
}

export function DeltaCreateForm({
  nodeId,
  onCreated,
  onClose,
}: {
  nodeId: string;
  onCreated: () => void;
  onClose: () => void;
}) {
  const [targetType, setTargetType] = useState<string>("");
  const [targetId, setTargetId] = useState<string>("");
  const [field, setField] = useState("");
  const [op, setOp] = useState<DeltaOp>("add");
  const [value, setValue] = useState("");
  const [description, setDescription] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const [entityList, setEntityList] = useState<EntitySummary[] | null>(null);
  const [entityListError, setEntityListError] = useState<string | null>(null);
  const [entityListTick, setEntityListTick] = useState(0);
  const [targetData, setTargetData] = useState<Record<string, unknown> | null>(null);
  const [dataError, setDataError] = useState<string | null>(null);

  useCancellableEffect((isCancelled) => {
    setTargetId("");
    setTargetData(null);
    setDataError(null);
    if (targetType === "") {
      setEntityList(null);
      setEntityListError(null);
      return;
    }
    setEntityList(null);
    setEntityListError(null);
    listEntities(targetType as EntityType)
      .then((res) => {
        if (!isCancelled()) setEntityList(res.items);
      })
      .catch((err) => {
        if (!isCancelled()) {
          setEntityList(null);
          setEntityListError(err instanceof ApiError ? err.code : CLIENT_NETWORK_ERROR);
        }
      });
  }, [targetType, entityListTick]);

  useCancellableEffect((isCancelled) => {
    if (targetType === "" || targetId === "") return;
    setTargetData(null);
    setDataError(null);
    getEntityDetail(targetType as EntityType, targetId)
      .then((res) => {
        if (!isCancelled()) setTargetData(res.data);
      })
      .catch((err) => {
        if (!isCancelled()) {
          setTargetData(null);
          setDataError(err instanceof ApiError ? err.code : CLIENT_NETWORK_ERROR);
        }
      });
  }, [targetType, targetId]);

  useEffect(() => {
    setField("");
    setValue("");
    setSubmitError(null);
  }, [targetType, targetId]);

  const fieldOptions = entityDeltaFieldOptions(targetType, targetData?.ability_panel);
  const selectedOption = fieldOptions.find((o) => o.key === field);
  const currentValue = deltaFieldCurrentValue(targetType, field, targetData);
  const numericField = selectedOption?.numeric ?? isNumericField(targetType, field);
  const setOnlyField = isSetOnlyField(targetType, field);
  const opInfo = inferOpOptions({ array: isArrayField(targetType, field), currentValue, setOnly: setOnlyField });

  function handleFieldChange(next: string) {
    setField(next);
    setOp(
      inferOpOptions({
        array: isArrayField(targetType, next),
        currentValue: deltaFieldCurrentValue(targetType, next, targetData),
        setOnly: isSetOnlyField(targetType, next),
      }).default,
    );
  }

  async function handleSubmit() {
    if (submitting) return;
    if (targetType === "" || targetId === "") {
      setSubmitError("请选择变更目标");
      return;
    }
    if (field === "") {
      setSubmitError("请选择变更字段");
      return;
    }
    const desc = description.trim();
    if (desc === "") {
      setSubmitError("请填写描述（本节点触发了什么变化）");
      return;
    }
    const built = buildDeltaChange({
      field,
      op,
      rawValue: value,
      numeric: numericField,
      currentValue,
      panelLeaf: selectedOption?.panelLeaf === true,
    });
    if ("error" in built) {
      setSubmitError(built.error);
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    try {
      await createDelta({
        node_id: nodeId,
        target_type: targetType,
        target_id: targetId,
        changes: [built.change],
        description: desc,
      });
      useUiStore.getState().showToast("已记录变更");
      onCreated();
    } catch (err) {
      if (err instanceof ApiError && err.code === "OUTLINE_NODE_NOT_FOUND") {
        useUiStore.getState().showToast("节点不存在（可能已被删除），无法记录变更", "error");
        onClose();
        return;
      }
      setSubmitError(err instanceof ApiError ? err.message : "提交失败，请重试");
    } finally {
      setSubmitting(false);
    }
  }

  const entityType = targetType as EntityType;

  return (
    <div className="mb-3 space-y-3 rounded-md border border-border bg-muted/40 p-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <p className="mb-1 text-xs font-medium text-foreground">目标类型</p>
          <Select
            className="w-full"
            value={targetType}
            onChange={(value) => setTargetType(value)}
            aria-label="目标类型"
            options={[
              { value: "", label: "请选择目标类型" },
              ...DELTA_TARGET_TYPE_OPTIONS.map((t) => ({ value: t.value, label: t.label })),
            ]}
          />
        </div>
        <div>
          <p className="mb-1 text-xs font-medium text-foreground">目标</p>
          <DeltaTargetPicker
            targetType={targetType}
            targetId={targetId}
            entityType={entityType}
            entityList={entityList}
            entityListError={entityListError}
            onRetry={() => setEntityListTick((t) => t + 1)}
            onSelectTarget={setTargetId}
          />
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-[1fr_auto_1fr]">
        <div>
          <p className="mb-1 text-xs font-medium text-foreground">字段</p>
          <Select
            className="w-full"
            value={field}
            onChange={(value) => handleFieldChange(value)}
            aria-label="变更字段"
            options={[
              { value: "", label: "请选择字段" },
              ...fieldOptions.map((f) => ({ value: f.key, label: f.label })),
            ]}
          />
        </div>
        <div>
          <p className="mb-1 text-xs font-medium text-foreground">操作</p>
          <span
            className="block"
            title={setOnlyField ? "该字段为事实字段（写路径同步当前值），只能「设为」" : undefined}
          >
            <Select
              className="w-full min-w-20"
              value={op}
              onChange={(value) => setOp(value as DeltaOp)}
              aria-label="操作"
              options={opInfo.options.map((o) => ({ value: o, label: OP_OPTION_LABEL[o] }))}
            />
          </span>
        </div>
        <div>
          <p className="mb-1 text-xs font-medium text-foreground">
            {op === "set" || op === "update" ? "新值" : op === "add" ? "追加值" : "移除值"}
          </p>
          <Input
            autoComplete="off"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={op === "remove" ? "按值匹配删除" : ""}
          />
        </div>
      </div>

      {op === "update" && (
        <p className="text-xs text-muted-foreground">
          {dataError !== null ? (
            <>
              目标数据获取失败，无法自动取旧值（
              {dataError === "ENTITY_NOT_FOUND" ? "目标已不存在" : "请稍后重试"}
）——可将操作改为「设为」
            </>
          ) : (
            <>旧值：{formatDeltaValue(currentValue)}（自动取自目标当前数据，无需手填）</>
          )}
        </p>
      )}

      <div>
        <p className="mb-1 text-xs font-medium text-foreground">描述</p>
        <Input.TextArea
          className="resize-none"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={2}
          maxLength={500}
          placeholder="本节点触发了什么变化，如：张三获得断剑认可"
        />
      </div>

      {submitError !== null && <SaveError>{submitError}</SaveError>}
      <div className="flex items-center justify-end gap-2">
        <Button onClick={onClose} disabled={submitting}>
          取消
        </Button>
        <Button type="primary" onClick={() => void handleSubmit()} disabled={submitting}>
          {submitting ? "提交中…" : "创建变更"}
        </Button>
      </div>
    </div>
  );
}

function targetTypeLabelOf(t: EntityType): string {
  return targetTypeLabel(t);
}
