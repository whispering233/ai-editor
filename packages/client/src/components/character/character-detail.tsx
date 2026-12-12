import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { formatTimestamp, MENTION_DEFAULT_CHAPTER_LIMIT } from "@whispering233/ai-editor-shared";
import type { CharacterMentionsRes, ComputeStateResult } from "@whispering233/ai-editor-shared";
import { Button, Input, Select, Tabs } from "antd";
import { ComputeResult } from "../delta/compute-preview";
import { PanelTree } from "./panel-tree";
import { CharacterMentions } from "./character-mentions";
import { CharacterRelations } from "./character-relations";
import { partitionCharacterRelations } from "../../lib/character-relations";
import { EmptyState } from "../ui/empty-state";
import { ErrorBanner } from "../ui/error-banner";
import { PageHeader } from "../ui/page-header";
import { SaveStatus, type SaveState } from "../ui/save-status";
import { SectionCard } from "../ui/section-card";
import { CustomFieldsEditor } from "../ui/custom-fields-editor";
import { TagsEditor } from "../ui/tags-editor";
import { navigate } from "../../hooks/use-route";
import { useDataRefresh } from "../../hooks/use-data-refresh";
import { useUnsavedGuard } from "../../hooks/use-unsaved-guard";
import { confirmLeave } from "../../lib/leave-guard";
import {
  ApiError,
  CLIENT_NETWORK_ERROR,
  computeDeltaState,
  deleteEntity,
  getEntityDetail,
  listCharacterMentions,
  updateEntity,
  type EntityDetailRes,
} from "../../lib/api";
import {
  characterDetailFields,
  hasCharacterBasicsErrors,
  isEmptyTextField,
  isSingleLineField,
  resolveCurrentAtNode,
  resolveTabState,
  readOnlyFieldValue,
  validateCharacterBasics,
  DESCRIPTION_EMPTY_HINT,
  OUTLINE_LOADING_TEXT,
  type CharacterBasicsErrors,
  type CharacterPositionState,
  type CharacterViewTab,
} from "../../lib/character-detail";
import { diffData, fieldControlId, type DetailFieldConfig } from "../../lib/entity-detail";
import { entityListPath } from "../../lib/entity-paths";
import { chapterNodeOptions, type FlatNodeOption } from "../../lib/outline-tree";
import { useSaveShortcut } from "../../lib/save-shortcut";
import { useProjectStore } from "../../stores/project";
import { useUiStore } from "../../stores/ui";
import { cn } from "../../lib/utils";
import { skeletonClass } from "../../lib/styles";
import { Field } from "@/components/ui/field";
import { FieldError } from "@/components/ui/field-error";
import { SaveError } from "@/components/ui/save-error";

const ENTITY_TYPE = "character";
const LIST_ROUTE = entityListPath("character");

function fieldValue(raw: unknown): string {
  return raw === undefined || raw === null ? "" : String(raw);
}

function FieldControl({
  field,
  value,
  onChange,
  id,
}: {
  field: DetailFieldConfig;
  value: unknown;
  onChange: (v: unknown) => void;
  id?: string;
}) {
  switch (field.control) {
    case "textarea":
      return (
        <Input.TextArea
          id={id}
          value={fieldValue(value)}
          onChange={(e) => onChange(e.target.value)}
          rows={3}
        />
      );
    case "number":
      return (
        <Input
          id={id}
          type="number"
          value={fieldValue(value)}
          onChange={(e) => onChange(e.target.value === "" ? undefined : Number(e.target.value))}
        />
      );
    case "tags":
      return (
        <TagsEditor
          values={Array.isArray(value) ? (value as string[]) : []}
          onChange={onChange}
          placeholder="输入后回车添加下一项"
        />
      );
    case "select":
      return (
        <Select
          id={id}
          className="w-full"
          allowClear
          placeholder="未分级"
          value={fieldValue(value) || undefined}
          onChange={(v: string | undefined) => onChange(v ?? null)}
          options={(field.options ?? []).map((opt) => ({
            value: opt,
            label: field.optionsLabels?.[opt] ?? opt,
          }))}
        />
      );
    default:
      return <Input id={id} value={fieldValue(value)} onChange={(e) => onChange(e.target.value)} />;
  }
}

function ProfileRow({
  label,
  fullWidth,
  children,
}: {
  label: string;
  fullWidth?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={cn("flex items-start gap-2", fullWidth === true && "md:col-span-2")}>
      <span className="h-8 w-16 shrink-0 text-sm leading-8 text-muted-foreground">{label}</span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

function ReadOnlyValue({ value, multiline }: { value: unknown; multiline: boolean }) {
  const text = readOnlyFieldValue(value);
  if (text === "") return <span className="text-muted-foreground/70">—</span>;
  return (
    <span
      className={cn("text-foreground", multiline ? "whitespace-pre-wrap break-words" : "truncate")}
    >
      {text}
    </span>
  );
}

function ReadOnlyCell({ value, multiline }: { value: unknown; multiline: boolean }) {
  return (
    <div className={cn("text-sm leading-5", multiline ? "py-1.5" : "flex h-8 items-center")}>
      <ReadOnlyValue value={value} multiline={multiline} />
    </div>
  );
}

function ProfileField({
  field,
  value,
  onChange,
  readOnly,
  error,
  hint,
}: {
  field: DetailFieldConfig;
  value: unknown;
  onChange: (v: unknown) => void;
  readOnly: boolean;
  error: string | null;
  hint: string | null;
}) {
  const fullWidth = !isSingleLineField(field);
  return (
    <ProfileRow label={field.label} fullWidth={fullWidth}>
      {readOnly ? (
        <ReadOnlyCell
          value={
            typeof value === "string" && field.optionsLabels !== undefined
              ? (field.optionsLabels[value] ?? value)
              : value
          }
          multiline={fullWidth}
        />
      ) : (
        <FieldControl field={field} value={value} onChange={onChange} />
      )}
      {error !== null && <FieldError className="mt-1">{error}</FieldError>}
      {error === null && hint !== null && (
        <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
      )}
    </ProfileRow>
  );
}

export function CharacterFieldsForm({
  fields,
  values,
  onChange,
  fieldErrors,
  fieldHints,
}: {
  fields: readonly DetailFieldConfig[];
  values: Record<string, unknown>;
  onChange: (key: string, value: unknown) => void;
  fieldErrors?: Partial<Record<string, string | null>>;
  fieldHints?: Partial<Record<string, string | null>>;
}) {
  return (
    <div className="flex flex-col gap-3">
      {fields.map((f) => {
        const error = fieldErrors?.[f.key] ?? null;
        const hint = fieldHints?.[f.key] ?? null;
        const controlId = fieldControlId("character-field", f);
        return (
          <Field key={f.key} label={f.label} id={controlId}>
            <FieldControl
              field={f}
              value={values[f.key]}
              onChange={(v) => onChange(f.key, v)}
              id={controlId ?? undefined}
            />
            {error !== null && <FieldError className="mt-1">{error}</FieldError>}
            {error === null && hint !== null && (
              <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
            )}
          </Field>
        );
      })}
    </div>
  );
}

function CharacterProfile({
  name,
  onNameChange,
  values,
  onFieldChange,
  readOnly,
  basicsErrors,
  showCustomFields,
  selfId,
}: {
  name: string;
  onNameChange: (v: string) => void;
  values: Record<string, unknown>;
  onFieldChange: (key: string, value: unknown) => void;
  readOnly?: boolean;
  basicsErrors?: CharacterBasicsErrors;
  showCustomFields: boolean;
  selfId?: string;
}) {
  const fields = characterDetailFields();
  const descriptionHint =
    readOnly !== true && isEmptyTextField(values.description) ? DESCRIPTION_EMPTY_HINT : null;
  return (
    <SectionCard>
      <div className="grid gap-x-4 gap-y-3 md:grid-cols-2">
        <ProfileRow label="姓名">
          {readOnly === true ? (
            <div className="flex h-8 items-center text-sm leading-5 text-foreground">{name}</div>
          ) : (
            <Input value={name} onChange={(e) => onNameChange(e.target.value)} />
          )}
          {basicsErrors?.name != null && (
            <FieldError className="mt-1">{basicsErrors.name}</FieldError>
          )}
        </ProfileRow>
        {fields.map((f) => (
          <ProfileField
            key={f.key}
            field={f}
            value={values[f.key]}
            onChange={(v) => onFieldChange(f.key, v)}
            readOnly={readOnly === true}
            error={f.key === "description" ? (basicsErrors?.description ?? null) : null}
            hint={f.key === "description" ? descriptionHint : null}
          />
        ))}
      </div>

      <PanelTree
        panel={values.ability_panel}
        onChange={(next) => onFieldChange("ability_panel", next)}
        readOnly={readOnly === true}
        selfId={selfId}
      />

      {showCustomFields && (
        <div className="mt-4 border-t border-border pt-3">
          <p className="mb-1 text-sm font-medium text-foreground">自定义字段</p>
          {readOnly === true ? (
            <div className="flex flex-col gap-1 text-sm">
              {Object.entries((values.custom_fields ?? {}) as Record<string, unknown>).map(
                ([k, v]) => (
                  <div key={k} className="flex items-baseline gap-2">
                    <span className="shrink-0 text-muted-foreground">{k}</span>
                    <span className="min-w-0 flex-1 truncate text-foreground">
                      {readOnlyFieldValue(v)}
                    </span>
                  </div>
                ),
              )}
            </div>
          ) : (
            <CustomFieldsEditor
              value={values.custom_fields as Record<string, unknown> | undefined}
              onChange={(v) => onFieldChange("custom_fields", v)}
            />
          )}
        </div>
      )}
    </SectionCard>
  );
}

function CharacterCurrentTab({
  detail,
  currentPosition,
  positionState,
  chapterNodes,
  outlineLoaded,
  outlineLoading,
  onLoadOutline,
}: {
  detail: EntityDetailRes;
  currentPosition: string | null;
  positionState: CharacterPositionState;
  chapterNodes: readonly FlatNodeOption[];
  outlineLoaded: boolean;
  outlineLoading: boolean;
  onLoadOutline: () => void;
}) {
  const nodeTitles = new Map(chapterNodes.map((o) => [o.id, o.label]));

  const [atNodeId, setAtNodeId] = useState<string>(() =>
    resolveCurrentAtNode(
      currentPosition,
      chapterNodes.map((o) => o.id),
    ),
  );
  const [result, setResult] = useState<ComputeStateResult | null>(null);
  const [computing, setComputing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setAtNodeId((prev) => {
      if (prev !== "") return prev;
      return resolveCurrentAtNode(
        currentPosition,
        chapterNodes.map((o) => o.id),
      );
    });
  }, [currentPosition, chapterNodes]);

  useEffect(() => {
    if (detail.deltaCount === 0 || atNodeId === "") {
      setResult(null);
      return;
    }
    let cancelled = false;
    setComputing(true);
    setError(null);
    computeDeltaState({ target_type: ENTITY_TYPE, target_id: detail.id, at_node_id: atNodeId })
      .then((res) => {
        if (!cancelled) setResult(res);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setResult(null);
        if (err instanceof ApiError && err.code === "OUTLINE_NODE_NOT_FOUND") {
          setError("该节点已不存在，请重新选择进度节点");
        } else {
          setError(
            err instanceof ApiError ? err.message : "无法连接服务，请确认 ai-editor 服务已启动",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setComputing(false);
      });
    return () => {
      cancelled = true;
    };
  }, [detail.id, detail.deltaCount, atNodeId]);

  const stateValues = result?.state ?? detail.data;
  const showUnsetHint = positionState === "unset";
  const showInvalidHint = positionState === "invalid";
  const showOutlineLoadingHint = positionState === "ok" && !outlineLoaded && outlineLoading;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex flex-col gap-1">
          <span className="text-xs text-muted-foreground">进度节点（到达该节点时的累积状态）</span>
          {!outlineLoaded ? (
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground">
                {outlineLoading ? OUTLINE_LOADING_TEXT : "大纲未加载"}
              </span>
              {!outlineLoading && (
                <Button size="small" onClick={onLoadOutline}>
                  加载大纲
                </Button>
              )}
            </div>
          ) : (
            <Select
              className="min-w-56"
              value={atNodeId}
              onChange={(value) => setAtNodeId(value)}
              aria-label="进度节点"
              popupMatchSelectWidth={false}
              showSearch
              optionFilterProp="label"
              options={[
                { value: "", label: "请选择大纲节点" },
                ...chapterNodes.map((o) => ({
                  value: o.id,
                  label: `${"　".repeat(o.depth)}${o.label}`,
                })),
              ]}
            />
          )}
        </div>
      </div>

      <p className="text-xs text-muted-foreground">由变更记录累积，只读</p>

      {showOutlineLoadingHint && (
        <p className="text-xs text-muted-foreground">{OUTLINE_LOADING_TEXT}</p>
      )}

      {showUnsetHint && (
        <p className="text-xs text-muted-foreground">
          未设置阅读进度，显示人物档案初始值——
          <a href="#/outline" className="text-link hover:underline">
            去大纲设进度
          </a>
        </p>
      )}

      {showInvalidHint && (
        <p className="text-xs text-muted-foreground">
          阅读进度已失效（节点已删除），显示人物档案初始值——
          <a href="#/outline" className="text-link hover:underline">
            去大纲重设
          </a>
        </p>
      )}

      {detail.deltaCount === 0 && (
        <p className="text-sm text-muted-foreground">暂无变更记录——当前状态即人物档案初始值</p>
      )}

      {error !== null && (
        <ErrorBanner message={error} />
      )}

      {computing && result === null && (
        <div className="space-y-2">
          <div className={cn(skeletonClass, "h-9")} />
          <div className={cn(skeletonClass, "h-9")} />
        </div>
      )}

      <CharacterProfile
        name={detail.name}
        onNameChange={() => {}}
        values={stateValues}
        onFieldChange={() => {}}
        readOnly
        showCustomFields={"custom_fields" in detail.data}
        selfId={detail.id}
      />

      {!computing && result !== null && (
        <ComputeResult result={result} currentData={detail.data} nodeTitles={nodeTitles} />
      )}
    </div>
  );
}

export interface CharacterMentionsState {
  data: CharacterMentionsRes | null;
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
  onRetry: () => void;
  onLoadMore: () => void;
  onOpenChapter: (chapterId: string) => void;
}

export interface CharacterDetailViewProps {
  detail: EntityDetailRes;
  name: string;
  onNameChange: (v: string) => void;
  form: Record<string, unknown>;
  onFieldChange: (key: string, value: unknown) => void;
  tab: CharacterViewTab;
  onTabChange: (tab: CharacterViewTab) => void;
  basicsErrors: CharacterBasicsErrors;
  saving: boolean;
  dirty: boolean;
  saveState?: SaveState;
  savedAt?: Date | null;
  saveError: string | null;
  onSave: () => void;
  onDelete: () => void;
  onReload: () => void;
  currentPosition: string | null;
  positionState: CharacterPositionState;
  chapterNodes: readonly FlatNodeOption[];
  outlineLoaded: boolean;
  outlineLoading: boolean;
  onLoadOutline: () => void;
  mentions?: CharacterMentionsState;
}

export function CharacterDetailView({
  detail,
  name,
  onNameChange,
  form,
  onFieldChange,
  tab,
  onTabChange,
  basicsErrors,
  saving,
  dirty,
  saveState = "idle",
  savedAt = null,
  saveError,
  onSave,
  onDelete,
  onReload,
  currentPosition,
  positionState,
  chapterNodes,
  outlineLoaded,
  outlineLoading,
  onLoadOutline,
  mentions,
}: CharacterDetailViewProps) {
  const otherCount = useMemo(
    () =>
      partitionCharacterRelations(detail.relations, {
        selfId: detail.id,
        selfName: detail.name,
      }).other.length,
    [detail.relations, detail.id, detail.name],
  );
  const mentionSummary = mentions?.data ?? null;

  return (
    <section>
      <PageHeader
        title={detail.name}
        truncateTitle
        divider={false}
        className="mb-3"
        action={
          <>
            <Button onClick={onSave} disabled={saving || !dirty}>
              {saving ? "保存中…" : "保存"}
            </Button>
            <Button danger onClick={onDelete}>
              移入回收站
            </Button>
          </>
        }
        description={
          <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
            <span className="min-w-0 truncate">
              创建于 {formatTimestamp(detail.createdAt)} · 更新于 {formatTimestamp(detail.updatedAt)}
            </span>
            {mentionSummary?.indexable === true && (
              <span className="shrink-0">
                出场 {mentionSummary.totalChapters} 章 · 首次{" "}
                {mentionSummary.first?.chapterLabel ?? "—"}
              </span>
            )}
            <SaveStatus state={saveState} savedAt={savedAt} />
          </div>
        }
      />

      {positionState === "invalid" && (
        <p className="mb-3 text-xs text-muted-foreground">
          阅读进度已失效（节点已删除）——
          <a href="#/outline" className="text-link hover:underline">
            去大纲重设
          </a>
        </p>
      )}

      <Tabs
        activeKey={tab}
        onChange={(key) => onTabChange(key as CharacterViewTab)}
        items={[
          {
            key: "initial",
            label: "人物档案",
            children: (
              <div className="flex flex-col gap-4">
                <CharacterProfile
                  name={name}
                  onNameChange={onNameChange}
                  values={form}
                  onFieldChange={onFieldChange}
                  basicsErrors={basicsErrors}
                  showCustomFields={"custom_fields" in detail.data}
                  selfId={detail.id}
                />
                {saveError !== null && <SaveError>{saveError}</SaveError>}
              </div>
            ),
          },
          {
            key: "current",
            label: "阅读进度",
            children: (
              <CharacterCurrentTab
                detail={detail}
                currentPosition={currentPosition}
                positionState={positionState}
                chapterNodes={chapterNodes}
                outlineLoaded={outlineLoaded}
                outlineLoading={outlineLoading}
                onLoadOutline={onLoadOutline}
              />
            ),
          },
          {
            key: "relations",
            label: "人物关系网",
            children: (
              <CharacterRelations detail={detail} onChanged={onReload} pane="network" />
            ),
          },
          {
            key: "other",
            label: `其他关联 · ${otherCount}`,
            children: <CharacterRelations detail={detail} onChanged={onReload} pane="other" />,
          },
          {
            key: "mentions",
            label: "正文提及",
            children: mentions === undefined ? null : <CharacterMentions {...mentions} />,
          },
        ]}
      />
    </section>
  );
}

export function CharacterDetail({ id, onSaved }: { id: string; onSaved?: () => void }) {
  const config = useProjectStore((s) => s.config);
  const outline = useProjectStore((s) => s.outline);
  const outlineLoading = useProjectStore((s) => s.outlineLoading);
  const loadOutline = useProjectStore((s) => s.loadOutline);
  const setCurrentFocus = useUiStore((s) => s.setCurrentFocus);

  const [detail, setDetail] = useState<EntityDetailRes | null>(null);
  const [loading, setLoading] = useState(false);
  const [notFound, setNotFound] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [form, setForm] = useState<Record<string, unknown> | null>(null);
  const [formName, setFormName] = useState<string>("");
  const [basicsErrors, setBasicsErrors] = useState<CharacterBasicsErrors>({
    name: null,
    description: null,
  });
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [userTab, setUserTab] = useState<CharacterViewTab | null>(null);
  const [mentions, setMentions] = useState<CharacterMentionsRes | null>(null);
  const [mentionsLoading, setMentionsLoading] = useState(false);
  const [mentionsLoadingMore, setMentionsLoadingMore] = useState(false);
  const [mentionsError, setMentionsError] = useState<string | null>(null);
  const mentionsSeqRef = useRef(0);

  useEffect(() => {
    setCurrentFocus({ focus_entity_type: ENTITY_TYPE, focus_entity_id: id });
  }, [id, setCurrentFocus]);

  async function loadDetail() {
    setLoading(true);
    setLoadError(null);
    setNotFound(false);
    try {
      const res = await getEntityDetail(ENTITY_TYPE, id);
      setDetail(res);
      setForm(JSON.parse(JSON.stringify(res.data)) as Record<string, unknown>);
      setFormName(res.name);
      setBasicsErrors({ name: null, description: null });
    } catch (err) {
      setDetail(null);
      setForm(null);
      setFormName("");
      if (err instanceof ApiError && err.code === "ENTITY_NOT_FOUND") {
        setNotFound(true);
      } else {
        setLoadError(err instanceof ApiError ? err.code : CLIENT_NETWORK_ERROR);
      }
    } finally {
      setLoading(false);
    }
  }

  async function loadMentions(offset = 0, append = false): Promise<void> {
    const seq = ++mentionsSeqRef.current;
    if (append) {
      setMentionsLoadingMore(true);
    } else {
      setMentionsLoading(true);
      setMentionsLoadingMore(false);
    }
    try {
      const res = await listCharacterMentions(id, {
        offset,
        limit: MENTION_DEFAULT_CHAPTER_LIMIT,
      });
      if (seq !== mentionsSeqRef.current) return;
      setMentions((prev) =>
        append && prev !== null ? { ...res, items: [...prev.items, ...res.items] } : res,
      );
      setMentionsError(null);
    } catch (err) {
      if (seq !== mentionsSeqRef.current) return;
      setMentionsError(err instanceof ApiError ? err.message : "网络请求失败，无法读取正文提及");
    } finally {
      if (seq === mentionsSeqRef.current) {
        setMentionsLoading(false);
        setMentionsLoadingMore(false);
      }
    }
  }

  useEffect(() => {
    setMentions(null);
    setMentionsError(null);
    void loadDetail();
    void loadMentions(0, false);
  }, [id]);

  useDataRefresh(() => {
    void loadDetail();
    void loadMentions(0, false);
  });

  useEffect(() => {
    if (config !== null && outline === null && !outlineLoading) void loadOutline();
  }, [config, outline, outlineLoading, loadOutline]);

  const chapterNodes = useMemo(() => chapterNodeOptions(outline), [outline]);

  const dirty =
    detail !== null &&
    form !== null &&
    (diffData(detail.data, form) !== null || formName.trim() !== detail.name);
  const saveState = saving ? "saving" : dirty ? "pending" : savedAt !== null ? "saved" : "idle";

  async function confirmDiscard(): Promise<boolean> {
    if (!dirty) return true;
    return useUiStore.getState().confirm({
      title: "放弃未保存的修改？",
      description: "当前角色的修改尚未保存，切换后将丢失",
    });
  }
  useUnsavedGuard(dirty, confirmDiscard);

  async function handleSave() {
    if (!detail || !form || saving) return false;
    const errors = validateCharacterBasics({ name: formName, description: form.description });
    setBasicsErrors(errors);
    if (hasCharacterBasicsErrors(errors)) return false;
    const changed = diffData(detail.data, form);
    const nextName = formName.trim();
    const nameChanged = nextName !== detail.name;
    if (!changed && !nameChanged) {
      useUiStore.getState().showToast("没有变更");
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      await updateEntity(ENTITY_TYPE, id, {
        ...(nameChanged ? { name: nextName } : {}),
        ...(changed ? { data: changed } : {}),
      });
      useUiStore.getState().showToast("已保存");
      setSavedAt(new Date());
      await loadDetail();
      void loadMentions(0, false);
      onSaved?.();
    } catch (err) {
      if (err instanceof ApiError && err.code === "ENTITY_NOT_FOUND") {
        setNotFound(true);
        return false;
      }
      setSaveError(err instanceof ApiError ? err.message : "保存失败，请重试");
      return false;
    } finally {
      setSaving(false);
    }
  }

  useSaveShortcut(() => handleSave(), detail !== null && form !== null);

  async function handleOpenChapter(chapterId: string): Promise<void> {
    if (!(await confirmLeave())) return;
    navigate(`/writing/${chapterId}`);
  }

  async function handleDelete() {
    if (!detail) return;
    try {
      const res = await deleteEntity(ENTITY_TYPE, id);
      const parts: string[] = [];
      if (res.cascaded.relations > 0) parts.push(`${res.cascaded.relations} 条关联`);
      if (res.cascaded.deltas > 0) parts.push(`${res.cascaded.deltas} 条变更记录`);
      useUiStore
        .getState()
        .showToast(
          `已移入回收站，可随时还原${parts.length > 0 ? `（含 ${parts.join("、")}）` : ""}`,
        );
      navigate(LIST_ROUTE);
    } catch (err) {
      useUiStore
        .getState()
        .showToast(err instanceof ApiError ? err.message : "删除失败，请重试", "error");
    }
  }

  if (notFound) {
    return (
      <EmptyState
        padding="lg"
        action={
          <div className="flex justify-center gap-2">
            <Button href="#/trash">去回收站</Button>
            <Button onClick={() => navigate(LIST_ROUTE)}>返回列表</Button>
          </div>
        }
      >
        该人物不存在或已被删除
      </EmptyState>
    );
  }

  if (loading && detail === null) {
    return (
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-3 rounded-md border border-border p-4">
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} className={cn(skeletonClass, "h-9")} />
          ))}
        </div>
        <div className="space-y-3 rounded-md border border-border p-4">
          {Array.from({ length: 3 }, (_, i) => (
            <div key={i} className={cn(skeletonClass, "h-9")} />
          ))}
        </div>
      </div>
    );
  }

  if (detail === null || form === null) {
    return (
      <ErrorBanner
        message={
          loadError === CLIENT_NETWORK_ERROR
            ? "无法连接服务，请确认 ai-editor 服务已启动。"
            : "详情加载失败，请重试。"
        }
        onRetry={() => void loadDetail()}
      />
    );
  }

  const tabState = resolveTabState({
    configLoaded: config !== null,
    currentPosition: config?.currentPosition ?? null,
    outlineLoaded: outline !== null,
    nodeIds: chapterNodes.map((o) => o.id),
  });

  return (
    <CharacterDetailView
      detail={detail}
      name={formName}
      onNameChange={setFormName}
      form={form}
      onFieldChange={(key, value) => setForm((prev) => (prev ? { ...prev, [key]: value } : prev))}
      tab={userTab ?? tabState.tab}
      onTabChange={setUserTab}
      basicsErrors={basicsErrors}
      saveState={saveState}
      savedAt={savedAt}
      positionState={tabState.positionState}
      saving={saving}
      dirty={dirty}
      saveError={saveError}
      onSave={() => void handleSave()}
      onDelete={() => void handleDelete()}
      onReload={() => void loadDetail()}
      currentPosition={config?.currentPosition ?? null}
      chapterNodes={chapterNodes}
      outlineLoaded={outline !== null}
      outlineLoading={outlineLoading}
      onLoadOutline={() => void loadOutline()}
      mentions={{
        data: mentions,
        loading: mentionsLoading,
        loadingMore: mentionsLoadingMore,
        error: mentionsError,
        onRetry: () => void loadMentions(0, false),
        onLoadMore: () => {
          if (mentions?.hasMore === true && !mentionsLoadingMore) {
            void loadMentions(mentions.items.length, true);
          }
        },
        onOpenChapter: (chapterId) => void handleOpenChapter(chapterId),
      }}
    />
  );
}
