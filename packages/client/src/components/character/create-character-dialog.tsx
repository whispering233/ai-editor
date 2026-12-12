import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Button, Input, Select } from "antd";
import type { AbilityPanelNode, EntitySummary } from "@whispering233/ai-editor-shared";
import { createEntity, getEntityDetail, listEntities } from "../../lib/api";
import {
  characterFieldsByKeys,
  CHARACTER_BASICS_DATA_KEYS,
  CHARACTER_MUTABLE_DATA_KEYS,
} from "../../lib/character-detail";
import {
  CHARACTER_CANDIDATE_LIMIT,
  DEFAULT_PANEL_CHOICE,
  PANEL_MODE_OPTIONS,
  findDuplicateCharacterName,
  panelFromCharacterData,
  panelFromTemplate,
  panelNodeCount,
  submitCharacterCreate,
  type CharacterCreateErrors,
  type PanelChoice,
} from "../../lib/character-create";
import { PANEL_TEMPLATES } from "../../lib/panel-tree";
import { useUiStore } from "../../stores/ui";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { CharacterFieldsForm } from "./character-detail";
import { FieldError } from "@/components/ui/field-error";
import { Field } from "@/components/ui/field";
import { SaveError } from "@/components/ui/save-error";

const TEMPLATE_OPTIONS = PANEL_TEMPLATES.filter((t) => t.id !== "blank");

const NO_ERRORS: CharacterCreateErrors = { name: null, role: null, description: null };

const SECTION_LABEL_CLASS = "text-sm font-medium text-foreground";

export interface CreateCharacterFormViewProps {
  name: string;
  onNameChange: (value: string) => void;
  values: Record<string, unknown>;
  onFieldChange: (key: string, value: unknown) => void;
  errors: CharacterCreateErrors;
  duplicateName: string | null;
  panelChoice: PanelChoice;
  onPanelChoiceChange: (patch: Partial<PanelChoice>) => void;
  copyCandidates: EntitySummary[] | null;
  copyLoading: boolean;
  copyError: string | null;
  panel: AbilityPanelNode[];
  panelHint: string | null;
  submitting: boolean;
  submitError: string | null;
  onSubmit: (e: FormEvent) => void;
  onCancel: () => void;
}

export function CreateCharacterFormView(props: CreateCharacterFormViewProps) {
  return (
    <Dialog open onOpenChange={(v) => !v && props.onCancel()}>
      <DialogContent width="2xl">
        <DialogHeader>
          <DialogTitle>新建人物</DialogTitle>
        </DialogHeader>
        <CreateCharacterFormBody {...props} />
      </DialogContent>
    </Dialog>
  );
}

export function CreateCharacterFormBody({
  name,
  onNameChange,
  values,
  onFieldChange,
  errors,
  duplicateName,
  panelChoice,
  onPanelChoiceChange,
  copyCandidates,
  copyLoading,
  copyError,
  panel,
  panelHint,
  submitting,
  submitError,
  onSubmit,
  onCancel,
}: CreateCharacterFormViewProps) {
  const basicsFields = characterFieldsByKeys(CHARACTER_BASICS_DATA_KEYS);
  const mutableFields = characterFieldsByKeys(CHARACTER_MUTABLE_DATA_KEYS);
  const panelCount = panelNodeCount(panel);
  const countLabel =
    panel.length === 0 ? "空白面板：不创建任何字段" : `将创建 ${panelCount} 个字段`;

  return (
    <form id="create-character-form" onSubmit={onSubmit} className="flex flex-col gap-4">
      <div className="flex flex-col gap-3">
        <p className={SECTION_LABEL_CLASS}>基础信息</p>
        <Field label="姓名" id="create-character-name">
          <Input
            id="create-character-name"
            value={name}
            onChange={(e) => onNameChange(e.target.value)}
            autoFocus
          />
          {errors.name !== null && <FieldError className="mt-1">{errors.name}</FieldError>}
        </Field>
        <CharacterFieldsForm
          fields={basicsFields}
          values={values}
          onChange={onFieldChange}
          fieldErrors={{ role: errors.role, description: errors.description }}
        />
      </div>

      <div className="flex flex-col gap-3 border-t border-border pt-3">
        <p className={SECTION_LABEL_CLASS}>可选字段</p>
        <CharacterFieldsForm fields={mutableFields} values={values} onChange={onFieldChange} />
      </div>

      <div className="flex flex-col gap-2 border-t border-border pt-3">
        <p className={SECTION_LABEL_CLASS}>能力面板</p>
        <div className="flex flex-wrap items-center gap-2">
          <Select
            className="w-40"
            value={panelChoice.mode}
            onChange={(value: PanelChoice["mode"]) => onPanelChoiceChange({ mode: value })}
            options={PANEL_MODE_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
            popupMatchSelectWidth={false}
            aria-label="能力面板来源"
          />
          {panelChoice.mode === "template" && (
            <Select
              className="w-56"
              value={panelChoice.templateId === "" ? undefined : panelChoice.templateId}
              onChange={(value: string) => onPanelChoiceChange({ templateId: value })}
              placeholder="选择模板"
              options={TEMPLATE_OPTIONS.map((t) => ({ value: t.id, label: t.label }))}
              popupMatchSelectWidth={false}
              aria-label="内置模板"
            />
          )}
          {panelChoice.mode === "copy" && (
            <Select
              className="w-56"
              value={panelChoice.sourceId === "" ? undefined : panelChoice.sourceId}
              onChange={(value: string) => onPanelChoiceChange({ sourceId: value })}
              placeholder={copyLoading ? "读取中…" : "选择源角色"}
              loading={copyLoading}
              options={(copyCandidates ?? []).map((c) => ({
                value: c.id,
                label:
                  typeof c.summary.role === "string" && c.summary.role !== ""
                    ? `${c.name}（${c.summary.role}）`
                    : c.name,
              }))}
              popupMatchSelectWidth={false}
              aria-label="源角色"
            />
          )}
        </div>
        <p className="text-xs text-muted-foreground">{countLabel}</p>
        {copyError !== null && <FieldError>{copyError}</FieldError>}
        {copyError === null && panelHint !== null && (
          <p className="text-xs text-muted-foreground">{panelHint}</p>
        )}
      </div>

      {duplicateName !== null && (
        <p className="text-xs text-muted-foreground">已有同名角色：{duplicateName}（仍可创建）</p>
      )}
      {submitError !== null && <SaveError>{submitError}</SaveError>}

      <DialogFooter>
        <Button onClick={onCancel}>取消</Button>
        <Button type="primary" htmlType="submit" loading={submitting}>
          创建
        </Button>
      </DialogFooter>
    </form>
  );
}

export function CreateCharacterDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (id: string) => void;
}) {
  const [name, setName] = useState("");
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [errors, setErrors] = useState<CharacterCreateErrors>(NO_ERRORS);
  const [panelChoice, setPanelChoice] = useState<PanelChoice>(DEFAULT_PANEL_CHOICE);
  const [characters, setCharacters] = useState<EntitySummary[] | null>(null);
  const [copyPanel, setCopyPanel] = useState<{
    sourceId: string;
    panel: AbilityPanelNode[];
  } | null>(null);
  const [copyLoading, setCopyLoading] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName("");
    setValues({});
    setErrors(NO_ERRORS);
    setPanelChoice(DEFAULT_PANEL_CHOICE);
    setCopyPanel(null);
    setCopyError(null);
    setSubmitError(null);
    setCharacters(null);
    let cancelled = false;
    listEntities("character", { limit: CHARACTER_CANDIDATE_LIMIT })
      .then((res) => {
        if (!cancelled) setCharacters(res.items);
      })
      .catch(() => {
        if (!cancelled) setCharacters([]);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  useEffect(() => {
    if (panelChoice.mode !== "copy" || panelChoice.sourceId === "") return;
    const sourceId = panelChoice.sourceId;
    setCopyLoading(true);
    setCopyError(null);
    let cancelled = false;
    getEntityDetail("character", sourceId)
      .then((detail) => {
        if (!cancelled) setCopyPanel({ sourceId, panel: panelFromCharacterData(detail.data) });
      })
      .catch(() => {
        if (!cancelled) {
          setCopyPanel(null);
          setCopyError("无法读取该角色的能力面板，请重试");
        }
      })
      .finally(() => {
        if (!cancelled) setCopyLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [panelChoice.mode, panelChoice.sourceId]);

  const panel = useMemo((): AbilityPanelNode[] => {
    if (panelChoice.mode === "blank") return [];
    if (panelChoice.mode === "template") {
      return panelChoice.templateId === "" ? [] : panelFromTemplate(panelChoice.templateId);
    }
    if (copyPanel !== null && copyPanel.sourceId === panelChoice.sourceId) return copyPanel.panel;
    return [];
  }, [panelChoice.mode, panelChoice.templateId, panelChoice.sourceId, copyPanel]);

  const panelHint = useMemo((): string | null => {
    if (panelChoice.mode === "template" && panelChoice.templateId === "") return "请选择模板";
    if (panelChoice.mode === "copy") {
      if (panelChoice.sourceId === "") return "请选择源角色";
      if (copyLoading) return "读取中…";
      if (copyPanel !== null && panel.length === 0) return "该角色没有能力面板结构";
    }
    return null;
  }, [
    panelChoice.mode,
    panelChoice.templateId,
    panelChoice.sourceId,
    copyLoading,
    copyPanel,
    panel,
  ]);

  const duplicateName = useMemo(
    () => (characters === null ? null : findDuplicateCharacterName(characters, name)),
    [characters, name],
  );

  function handlePanelChoiceChange(patch: Partial<PanelChoice>): void {
    setPanelChoice((prev) => {
      const next = { ...prev, ...patch };
      if (patch.mode === "template" && next.templateId === "") {
        next.templateId = TEMPLATE_OPTIONS[0]?.id ?? "";
      }
      return next;
    });
  }

  function handleFieldChange(key: string, value: unknown): void {
    setValues((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => {
      if (prev[key as keyof CharacterCreateErrors] === undefined) return prev;
      if (key === "role" || key === "description") return { ...prev, [key]: null };
      return prev;
    });
  }

  async function handleSubmit(e: FormEvent): Promise<void> {
    e.preventDefault();
    const result = await submitCharacterCreate(
      { name, values, panel },
      {
        createEntity,
        onSubmittingStart: () => {
          setSubmitting(true);
          setSubmitError(null);
        },
        onSubmittingEnd: () => setSubmitting(false),
      },
    );
    if (result.kind === "invalid") {
      setErrors(result.errors);
      return;
    }
    if (result.kind === "created") {
      useUiStore.getState().showToast("已创建人物");
      onOpenChange(false);
      onCreated(result.id);
      return;
    }
    setSubmitError(result.message);
  }

  if (!open) return null;

  return (
    <CreateCharacterFormView
      name={name}
      onNameChange={(value) => {
        setName(value);
        setErrors((prev) => (prev.name === null ? prev : { ...prev, name: null }));
      }}
      values={values}
      onFieldChange={handleFieldChange}
      errors={errors}
      duplicateName={duplicateName}
      panelChoice={panelChoice}
      onPanelChoiceChange={handlePanelChoiceChange}
      copyCandidates={characters}
      copyLoading={copyLoading}
      copyError={copyError}
      panel={panel}
      panelHint={panelHint}
      submitting={submitting}
      submitError={submitError}
      onSubmit={(e) => void handleSubmit(e)}
      onCancel={() => onOpenChange(false)}
    />
  );
}
