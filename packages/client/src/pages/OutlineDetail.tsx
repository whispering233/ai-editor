import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import {
  buildDeductionMarks,
  formatMonthDay,
  formatTimestamp,
  MAX_CHAPTER_RESULT_SUMMARY_CHARS,
  type OutlineNode,
  MAX_NODE_SUMMARY_CHARS,
  MAX_NODE_TITLE_CHARS,
} from "@whispering233/ai-editor-shared";
import {
  AimOutlined,
  BranchesOutlined,
  EditOutlined,
  SaveOutlined,
} from "@ant-design/icons";
import { CreateRelationDialog } from "../components/entity/create-relation-dialog";
import { RelationsView } from "../components/entity/relations-view";
import { NodeDeltaList } from "../components/delta/node-delta-list";
import { DeltaCreateForm } from "../components/delta/delta-create-form";
import { TYPE_LABEL } from "../components/outline/dialogs";
import { Button, Input, Select } from "antd";
import { TypeChip } from "@/components/ui/tag-chip";
import { TagsEditor } from "@/components/ui/tags-editor";
import { PanelHeader } from "@/components/ui/panel-header";
import { SectionCard } from "@/components/ui/section-card";
import { SaveError } from "@/components/ui/save-error";
import { Field } from "@/components/ui/field";
import { ApiError, updateOutlineNode, type UpdateOutlineBody } from "../lib/api";
import { isPlainLeftClick } from "../lib/click";
import { diffData, fieldControlId } from "../lib/entity-detail";
import {
  buildOutlineDetailPatch,
  chapterTagPool,
  detailFieldsForNodeType,
  normalizeOutlineDataForm,
  sceneNodeOptions,
  sceneSelectValue,
  toggleConflictLevel,
  type NodeFieldConfig,
} from "../lib/outline-detail";
import { shouldCommitSummary, shouldCommitTitle } from "../lib/outline-tree";
import { formatTextLength } from "../lib/manuscript";
import { useSaveShortcut } from "../lib/save-shortcut";
import { useDataRefresh } from "../hooks/use-data-refresh";
import { useUnsavedGuard } from "../hooks/use-unsaved-guard";
import { isCurrentPositionHost, setCurrentPosition } from "../lib/current-position";
import {
  deductionMarkTitle,
  deductionMenuLabel,
  isDeductionMarkHost,
  submitDeductionMarks,
  toggledDeductionNodes,
} from "../lib/deduction";
import { useProjectStore } from "../stores/project";
import { useUiStore } from "../stores/ui";

export function isOutlineDetailDirty(
  baseline: OutlineNode,
  titleValue: string,
  summaryValue: string,
  dataForm: Record<string, unknown>,
): boolean {
  const rawBaseline = baseline.data ?? {};
  const baselineData = normalizeOutlineDataForm(rawBaseline);
  const { normalizedData } = buildOutlineDetailPatch(baselineData, dataForm);
  return (
    shouldCommitTitle(baseline.title, titleValue) ||
    shouldCommitSummary(baseline.summary, summaryValue) ||
    diffData(baselineData, normalizeDefaultStatus(baselineData, normalizedData)) !== null
  );
}

function normalizeDefaultStatus(
  baselineData: Record<string, unknown>,
  dataForm: Record<string, unknown>,
): Record<string, unknown> {
  if (baselineData.status !== undefined || dataForm.status !== "draft") return dataForm;
  return { ...dataForm, status: undefined };
}

export default function OutlineDetail({
  node,
  nodeId,
  onReload,
  leading,
  headerActions,
  onNavigate,
}: {
  node: OutlineNode;
  nodeId: string;
  onReload: () => Promise<void>;
  leading?: ReactNode;
  headerActions?: ReactNode;
  onNavigate?: (path: string) => void | Promise<void>;
}) {
  const outline = useProjectStore((s) => s.outline);
  const config = useProjectStore((s) => s.config);
  const [titleValue, setTitleValue] = useState(node.title);
  const [summaryValue, setSummaryValue] = useState(node.summary ?? "");
  const [dataForm, setDataForm] = useState<Record<string, unknown>>(
    () => JSON.parse(JSON.stringify(node.data ?? {})) as Record<string, unknown>,
  );
  const [baseline, setBaseline] = useState<OutlineNode>(node);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [settingCurrent, setSettingCurrent] = useState(false);
  const [markingDeduction, setMarkingDeduction] = useState(false);
  const [relationDialogOpen, setRelationDialogOpen] = useState(false);
  const [relKey, setRelKey] = useState(0);
  const [deltaFormOpen, setDeltaFormOpen] = useState(false);
  const [deltaReloadKey, setDeltaReloadKey] = useState(0);

  useDataRefresh(() => {
    setRelKey((k) => k + 1);
    setDeltaReloadKey((k) => k + 1);
  });

  const fields = detailFieldsForNodeType(node.type);
  const sceneOptions = sceneNodeOptions(outline?.children ?? []);
  const tagPool = useMemo(
    () => chapterTagPool(outline?.children ?? []).map((t) => t.value),
    [outline],
  );
  const isCurrent = config?.currentPosition === nodeId;
  const currentPositionHost = isCurrentPositionHost(node.type);
  const deduction = useMemo(
    () => buildDeductionMarks(outline, config?.deductionNodes ?? []),
    [outline, config?.deductionNodes],
  );
  const deductionMark = deduction.find((mark) => mark.nodeId === nodeId);

  const setCurrentFocus = useUiStore((s) => s.setCurrentFocus);
  const deductionVisible = deduction.length > 0;
  useEffect(() => {
    setCurrentFocus(deductionVisible ? { focus_deduction: true } : null);
  }, [deductionVisible, setCurrentFocus]);

  const deductionHost = isDeductionMarkHost(node.type);
  const textLengthLabel = formatTextLength(
    node.type === "chapter" ? (node.metadata?.textLength ?? 0) : 0,
  );

  useEffect(() => {
    if (node.id !== baseline.id) {
      setTitleValue(node.title);
      setSummaryValue(node.summary ?? "");
      setDataForm(JSON.parse(JSON.stringify(node.data ?? {})) as Record<string, unknown>);
      setBaseline(node);
      return;
    }
    if (isOutlineDetailDirty(baseline, titleValue, summaryValue, dataForm)) return;
    setTitleValue(node.title);
    setSummaryValue(node.summary ?? "");
    setDataForm(JSON.parse(JSON.stringify(node.data ?? {})) as Record<string, unknown>);
    setBaseline(node);
  }, [node]);

  const dirty = isOutlineDetailDirty(baseline, titleValue, summaryValue, dataForm);

  async function confirmDiscard(): Promise<boolean> {
    if (!dirty) return true;
    return useUiStore.getState().confirm({
      title: "放弃未保存的修改？",
      description: "当前节点的修改尚未保存，切换后将丢失",
    });
  }
  useUnsavedGuard(dirty, confirmDiscard);

  async function handleSave() {
    if (saving) return false;
    const title = titleValue.trim();
    if (title === "") {
      setSaveError("标题不能为空");
      return false;
    }
    const patch: UpdateOutlineBody = {};
    if (shouldCommitTitle(baseline.title, titleValue)) patch.title = title;
    if (shouldCommitSummary(baseline.summary, summaryValue)) patch.summary = summaryValue.trim();
    const { normalizedData, dataPatch } = buildOutlineDetailPatch(baseline.data ?? {}, dataForm);
    if (dataPatch !== null) patch.data = dataPatch;
    if (Object.keys(patch).length === 0) {
      setTitleValue(node.title);
      setSummaryValue(node.summary ?? "");
      setDataForm(JSON.parse(JSON.stringify(node.data ?? {})) as Record<string, unknown>);
      setBaseline(node);
      useUiStore.getState().showToast("没有变更");
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      await updateOutlineNode(node.id, patch);
      setTitleValue(title);
      setSummaryValue(summaryValue.trim());
      setDataForm(normalizedData);
      setBaseline({ ...node, title, summary: summaryValue.trim(), data: normalizedData });
      useUiStore.getState().showToast("已保存");
      await onReload();
    } catch (err) {
      if (err instanceof ApiError && err.code === "OUTLINE_NODE_NOT_FOUND") {
        await onReload();
        return false;
      }
      setSaveError(err instanceof ApiError ? err.message : "保存失败，请重试");
      return false;
    } finally {
      setSaving(false);
    }
  }

  function setDataField(key: string, value: unknown) {
    setDataForm((prev) => ({ ...prev, [key]: value }));
  }

  async function handleSetCurrent() {
    if (settingCurrent || isCurrent || !currentPositionHost) return;
    setSettingCurrent(true);
    try {
      await setCurrentPosition(node.id);
    } finally {
      setSettingCurrent(false);
    }
  }

  async function handleToggleDeduction() {
    if (markingDeduction || !deductionHost) return;
    setMarkingDeduction(true);
    try {
      await submitDeductionMarks(toggledDeductionNodes(deduction, node.id));
    } finally {
      setMarkingDeduction(false);
    }
  }

  useSaveShortcut(() => handleSave());

  return (
    <section className="flex min-h-0 flex-1 flex-col">
      <PanelHeader
        title={node.title}
        leading={leading}
        className="-mx-6"
        insetClassName="px-6"
        actions={
          <>
            {node.type === "chapter" && (
              <Button
                color="default"
                variant="text"
                size="small"
                href={`#/writing/${node.id}`}
                onClick={
                  onNavigate &&
                  ((e) => {
                    if (!isPlainLeftClick(e)) return;
                    e.preventDefault();
                    void onNavigate(`/writing/${node.id}`);
                  })
                }
                icon={<EditOutlined />}
                title="写正文"
                aria-label="写正文"
              />
            )}
            <Button
              color="default"
              variant="text"
              size="small"
              disabled={isCurrent || settingCurrent || !currentPositionHost}
              icon={<AimOutlined />}
              aria-label={isCurrent ? "阅读进度" : "设为阅读进度"}
              title={
                !currentPositionHost
                  ? "仅章节点可设为阅读进度（卷/场景不可标记）"
                  : isCurrent
                    ? "当前节点已是阅读进度位置"
                    : "标记为阅读进度位置（顶栏展示 + 定位跳转基准）"
              }
              onClick={() => void handleSetCurrent()}
            />
            {deductionHost && (
              <Button
                color="default"
                variant="text"
                size="small"
                disabled={markingDeduction}
                icon={<BranchesOutlined />}
                aria-label={deductionMenuLabel(deductionMark !== undefined)}
                title={
                  deductionMark !== undefined
                    ? "从推演边界集合中移出（剧情推演不再以本章为边界）"
                    : "标记为推演边界（剧情推演以本章为边界）"
                }
                onClick={() => void handleToggleDeduction()}
              />
            )}
            <Button
              type="primary"
              size="small"
              icon={<SaveOutlined />}
              loading={saving}
              disabled={!dirty || saving}
              title="保存"
              aria-label="保存"
              onClick={() => void handleSave()}
            />
            {headerActions}
          </>
        }
        meta={
          <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden text-xs text-muted-foreground">
            <TypeChip className="shrink-0" tone={node.type === "volume" ? "default" : "soft"}>
              {TYPE_LABEL[node.type]}
            </TypeChip>
            <span className="shrink-0" title={formatTimestamp(node.updatedAt)}>
              更新于 {formatMonthDay(node.updatedAt)}
            </span>
            {textLengthLabel !== null && (
              <span className="shrink-0 tabular-nums">{textLengthLabel}</span>
            )}
            {deductionMark !== undefined && (
              <TypeChip
                className="shrink-0"
                title={deductionMarkTitle(deductionMark, deduction.length)}
              >
                {deductionMark.label}
              </TypeChip>
            )}
            {isCurrent && <TypeChip className="shrink-0">阅读进度</TypeChip>}
          </div>
        }
      />

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <div className="flex flex-col gap-4">
          <div className="flex min-w-0 flex-col gap-4">
            <SectionCard title="基础信息">
              <div className="flex flex-col gap-3">
                <Field label="标题" id="outline-title">
                  <Input
                    id="outline-title"
                    value={titleValue}
                    onChange={(e) => setTitleValue(e.target.value)}
                    maxLength={MAX_NODE_TITLE_CHARS}
                    placeholder={`${TYPE_LABEL[node.type]}标题`}
                  />
                </Field>
                <Field label="摘要" id="outline-summary">
                  <Input.TextArea
                    id="outline-summary"
                    value={summaryValue}
                    onChange={(e) => setSummaryValue(e.target.value)}
                    maxLength={MAX_NODE_SUMMARY_CHARS}
                    rows={3}
                    placeholder="一句话概括本节点内容（可选）"
                  />
                </Field>
                {node.type === "chapter" && (
                  <Field label="实际摘要" id="outline-result-summary">
                    <Input.TextArea
                      id="outline-result-summary"
                      value={
                        typeof dataForm.result_summary === "string" ? dataForm.result_summary : ""
                      }
                      onChange={(e) => setDataField("result_summary", e.target.value)}
                      maxLength={MAX_CHAPTER_RESULT_SUMMARY_CHARS}
                      rows={3}
                      placeholder="写完后本章实际发生了什么（可选）"
                    />
                  </Field>
                )}
              </div>
            </SectionCard>

            <SectionCard title={`结构化信息（${TYPE_LABEL[node.type]}）`}>
              <div className="flex flex-col gap-3">
                {fields.map((f) => {
                  const controlId = fieldControlId("outline-field", f);
                  return (
                    <Field key={f.key} label={f.label} id={controlId}>
                      <FieldControl
                        field={f}
                        value={dataForm[f.key]}
                        sceneOptions={sceneOptions}
                        tagPool={tagPool}
                        onChange={(v) => setDataField(f.key, v)}
                        id={controlId ?? undefined}
                      />
                    </Field>
                  );
                })}
              </div>
              {saveError && <SaveError className="mt-3">{saveError}</SaveError>}
            </SectionCard>

            {node.type === "chapter" && (
              <SectionCard
                title="变更记录"
                action={
                  <Button size="small" onClick={() => setDeltaFormOpen((v) => !v)}>
                    {deltaFormOpen ? "收起" : "+ 新建变更"}
                  </Button>
                }
              >
                {deltaFormOpen && (
                  <DeltaCreateForm
                    nodeId={nodeId}
                    onCreated={() => {
                      setDeltaFormOpen(false);
                      setDeltaReloadKey((k) => k + 1);
                    }}
                    onClose={() => setDeltaFormOpen(false)}
                  />
                )}
                <NodeDeltaList nodeId={nodeId} reloadKey={deltaReloadKey} />
              </SectionCard>
            )}

            <SectionCard title="伏笔标记" className="border-dashed">
              <p className="text-sm text-muted-foreground">伏笔标记将在伏笔面板（S9）落地</p>
            </SectionCard>
          </div>

          <div className="flex min-w-0 flex-col gap-4">
            <SectionCard title="相关实体">
              <div className="mb-3 flex items-center justify-between">
                <p className="text-xs text-muted-foreground">本节点作为源的关系（1 跳）</p>
                <Button onClick={() => setRelationDialogOpen(true)}>+ 新增关联</Button>
              </div>
              <RelationsView
                scope={{ type: "outline_node", id: nodeId }}
                reloadKey={relKey}
                onOpenCreate={() => setRelationDialogOpen(true)}
              />
            </SectionCard>
          </div>
        </div>
      </div>

      {relationDialogOpen && (
        <CreateRelationDialog
          source={{ type: "outline_node", id: node.id, name: node.title, nodeType: node.type }}
          onCreated={() => setRelKey((k) => k + 1)}
          onClose={() => setRelationDialogOpen(false)}
        />
      )}
    </section>
  );
}

function FieldControl({
  field,
  value,
  sceneOptions,
  tagPool,
  onChange,
  id,
}: {
  field: NodeFieldConfig;
  value: unknown;
  sceneOptions: Array<{ id: string; label: string; depth: number }>;
  tagPool: string[];
  onChange: (v: unknown) => void;
  id?: string;
}) {
  switch (field.control) {
    case "select": {
      const current = typeof value === "string" && value !== "" ? value : (field.defaultValue ?? "");
      return (
        <Select
          id={id}
          className="w-full"
          value={current}
          onChange={(v) => onChange(v)}
          options={(field.options ?? []).map((opt) => ({
            value: opt,
            label: field.optionsLabels?.[opt] ?? opt,
          }))}
        />
      );
    }
    case "tags":
      return (
        <TagsEditor
          values={Array.isArray(value) ? (value as string[]) : []}
          onChange={onChange}
          placeholder="标签（回车添加，如：复仇线）"
          suggestions={tagPool}
          quickTags={tagPool}
        />
      );
    case "textarea":
      return (
        <Input.TextArea
          id={id}
          value={typeof value === "string" ? value : ""}
          onChange={(e) => onChange(e.target.value)}
          maxLength={field.maxLength}
          rows={3}
        />
      );
    case "checkbox-group": {
      const selected = Array.isArray(value) ? (value as string[]) : [];
      return (
        <div className="flex flex-wrap gap-x-4 gap-y-1.5">
          {(field.options ?? []).map((opt) => (
            <label
              key={opt}
              className="flex cursor-pointer items-center gap-1.5 text-sm text-foreground"
            >
              <input
                type="checkbox"
                checked={selected.includes(opt)}
                onChange={() => onChange(toggleConflictLevel(selected, opt))}
                className="size-4 accent-primary"
              />
              {field.optionsLabels?.[opt] ?? opt}
            </label>
          ))}
        </div>
      );
    }
    case "scene-select": {
      const current = sceneSelectValue(value);
      const stale = current !== "" && !sceneOptions.some((o) => o.id === current);
      return (
        <Select
          id={id}
          value={current}
          onChange={(value) => onChange(value)}
          options={[
            { value: "", label: "（未设置）" },
            ...(stale ? [{ value: current, label: `${current}（已删除）` }] : []),
            ...sceneOptions.map((o) => ({
              value: o.id,
              label: `${`　`.repeat(o.depth)}${o.label}`,
            })),
          ]}
        />
      );
    }
    default:
      return (
        <Input
          value={typeof value === "string" ? value : ""}
          onChange={(e) => onChange(e.target.value)}
          maxLength={field.maxLength}
        />
      );
  }
}
