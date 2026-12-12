import { useEffect, useMemo, useRef, useState } from "react";
import {
  DeleteOutlined,
  DownOutlined,
  ExportOutlined,
  ImportOutlined,
  LinkOutlined,
  LoadingOutlined,
} from "@ant-design/icons";
import { DEFAULT_REFERENCE_TYPE, MAX_ENTITY_LIST_LIMIT } from "@whispering233/ai-editor-shared";
import type { EntityDetailRes } from "../lib/api";
import {
  ApiError,
  createEntity,
  deleteEntity,
  getEntityDetail,
  listEntities,
  updateEntity,
} from "../lib/api";
import { applyTagSuggestion, suggestTags, tagsToInput } from "../lib/timeline";
import { navigate } from "../hooks/use-route";
import { useSaveShortcut } from "../lib/save-shortcut";
import { useUnsavedGuard } from "../hooks/use-unsaved-guard";
import { useUiStore } from "../stores/ui";
import { cn } from "../lib/utils";
import { skeletonClass } from "../lib/styles";
import { ErrorBanner } from "@/components/ui/error-banner";
import { Button, Dropdown, Input } from "antd";
import { SaveStatus, type SaveState } from "../components/ui/save-status";
import { PageTitle } from "../components/ui/page-title";
import { PageHeader } from "../components/ui/page-header";
import { TypeChip } from "../components/ui/tag-chip";
import { TagSuggest } from "../components/timeline/TagSuggest";
import {
  CreateRelationDialog,
  type RelationSource,
} from "../components/entity/create-relation-dialog";
import { DocumentEditor, type DocumentEditorApi } from "../components/blocknote/document-editor";
import { AUTOSAVE_DELAY_MS, createAutosave } from "../lib/manuscript";
import {
  downloadTextFile,
  exportDocumentJson,
  exportDocumentMarkdown,
  MARKDOWN_LOSSY_NOTICE,
  markdownImportConfirmMessage,
  planDocumentImport,
  readTextFile,
} from "../lib/document-io";
import { referenceMetadataDirty, referenceSaveData, referenceSource, referenceTypeLabel } from "../lib/reference";
import { FieldError } from "@/components/ui/field-error";
import { SaveError } from "@/components/ui/save-error";

interface EditForm {
  name: string;
  type: string;
  tagsInput: string;
  url: string;
}

const EMPTY_FORM: EditForm = { name: "", type: DEFAULT_REFERENCE_TYPE, tagsInput: "", url: "" };

export default function ReferenceDetail({ id, draft = false }: { id?: string; draft?: boolean }) {
  const setCurrentFocus = useUiStore((s) => s.setCurrentFocus);
  useEffect(() => {
    if (!draft && id !== undefined) {
      setCurrentFocus({ focus_entity_type: "reference", focus_entity_id: id });
    }
  }, [draft, id, setCurrentFocus]);

  const [detail, setDetail] = useState<EntityDetailRes | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const [form, setForm] = useState<EditForm>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [titleEditing, setTitleEditing] = useState(false);

  const [content, setContent] = useState("");
  const contentRef = useRef("");
  const [editorEpoch, setEditorEpoch] = useState(0);
  const [editorApi, setEditorApi] = useState<DocumentEditorApi | null>(null);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const retryRef = useRef<(() => void) | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [relationOpen, setRelationOpen] = useState(false);

  const [tagPool, setTagPool] = useState<string[]>([]);
  const [typePool, setTypePool] = useState<string[]>([]);
  useEffect(() => {
    let cancelled = false;
    listEntities("reference", { limit: MAX_ENTITY_LIST_LIMIT })
      .then((res) => {
        if (cancelled) return;
        const tagSet = new Set<string>();
        const typeSet = new Set<string>();
        for (const it of res.items) {
          const tags = it.summary?.tags;
          if (Array.isArray(tags))
            for (const t of tags) if (typeof t === "string" && t !== "") tagSet.add(t);
          const t = it.summary?.type;
          if (typeof t === "string" && t !== "") typeSet.add(t);
        }
        setTagPool([...tagSet].sort((a, b) => a.localeCompare(b)));
        setTypePool([...typeSet].sort((a, b) => a.localeCompare(b)));
      })
      .catch(() => {
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (draft || id === undefined) return;
    let cancelled = false;
    setDetail(null);
    setError(null);
    getEntityDetail("reference", id)
      .then((d) => {
        if (cancelled) return;
        setDetail(d);
        const data = d.data as Record<string, unknown>;
        setForm({
          name: d.name,
          type: (data?.type as string | undefined) ?? DEFAULT_REFERENCE_TYPE,
          tagsInput: tagsToInput(data?.tags),
          url: typeof data?.url === "string" ? (data.url as string) : "",
        });
        const initial = typeof data?.content === "string" ? (data.content as string) : "";
        contentRef.current = initial;
        setContent(initial);
        setEditorEpoch((epoch) => epoch + 1);
        setSaveState("idle");
        setSavedAt(null);
        setSaveError(null);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof ApiError ? e.message : "加载失败，请重试");
      });
    return () => {
      cancelled = true;
    };
  }, [draft, id, reloadTick]);

  async function saveContent(text: string): Promise<void> {
    if (draft || id === undefined || text === "") return;
    setSaveState("saving");
    try {
      await updateEntity("reference", id, { data: { content: text } });
      setSaveError(null);
      setSaveState(contentRef.current === text ? "saved" : "pending");
      setSavedAt(new Date());
    } catch (err) {
      const message = err instanceof ApiError ? err.message : "保存失败，请重试";
      setSaveState("idle");
      setSaveError(message);
      retryRef.current = () => void saveContent(text);
    }
  }

  const saveRef = useRef(saveContent);
  useEffect(() => {
    saveRef.current = saveContent;
  });
  const autosave = useMemo(
    () => createAutosave({ delayMs: AUTOSAVE_DELAY_MS, save: (text) => saveRef.current(text) }),
    [],
  );

  useEffect(() => () => void autosave.flush(), [autosave]);

  function handleEditorChange(next: string): void {
    contentRef.current = next;
    if (draft) return;
    setSaveState("pending");
    autosave.schedule(next);
  }

  const tagSuggestions = suggestTags(form.tagsInput, tagPool);

  const source = referenceSource(detail?.data as Record<string, unknown> | undefined);

  const metadataDirty =
    !draft && detail !== null && referenceMetadataDirty(detail, form);

  const displayedSaveState = saving ? "saving" : metadataDirty ? "pending" : saveState;

  async function confirmDiscardMetadata(): Promise<boolean> {
    if (!metadataDirty) return true;
    return useUiStore.getState().confirm({
      title: "放弃未保存的修改？",
      description: "当前参考资料的元信息修改尚未保存，离开后将丢失",
    });
  }
  useUnsavedGuard(metadataDirty, confirmDiscardMetadata);

  async function refreshDetail(): Promise<void> {
    if (id === undefined) return;
    try {
      setDetail(await getEntityDetail("reference", id));
    } catch {
    }
  }

  async function commitTitle() {
    const name = form.name.trim();
    if (name === "" || detail === null || name === detail.name) {
      setTitleEditing(false);
      return;
    }
    setSaving(true);
    setFormError(null);
    setNameError(null);
    try {
      await updateEntity("reference", detail.id, { name });
      setDetail((d) => (d ? { ...d, name } : d));
      useUiStore.getState().showToast("已保存", "success", "save");
      setTitleEditing(false);
      void refreshDetail();
    } catch (e) {
      setFormError(e instanceof ApiError ? e.message : "保存失败，请重试");
    } finally {
      setSaving(false);
    }
  }

  async function handleSave() {
    if (saving) return false;
    const name = form.name.trim();
    if (name === "") {
      setNameError("名称必填");
      setTitleEditing(true);
      return false;
    }
    setNameError(null);
    setSaving(true);
    setFormError(null);
    try {
      const data = referenceSaveData(form, contentRef.current);
      if (draft) {
        const res = await createEntity("reference", { name, data });
        useUiStore.getState().showToast(`已创建参考资料《${name}》`);
        useUiStore.getState().notifyDataChanged();
        navigate(`#/references/${res.id}`);
      } else if (detail !== null) {
        await updateEntity("reference", detail.id, { name, data });
        setDetail((prev) =>
          prev ? { ...prev, name, data: { ...prev.data, ...data } } : prev,
        );
        autosave.reset();
        setSaveError(null);
        setSaveState("saved");
        setSavedAt(new Date());
        useUiStore.getState().showToast("已保存", "success", "save");
        useUiStore.getState().notifyDataChanged();
        void refreshDetail();
      }
    } catch (e) {
      setFormError(e instanceof ApiError ? e.message : "保存失败，请重试");
      return false;
    } finally {
      setSaving(false);
    }
  }

  useSaveShortcut(() => handleSave(), draft || detail !== null);

  async function handleDelete() {
    if (detail === null) return;
    try {
      await deleteEntity("reference", detail.id);
      useUiStore.getState().showToast("已移入回收站，可随时还原；推送到云端后，另一台也会同步删除");
      navigate("#/references");
    } catch (e) {
      useUiStore
        .getState()
        .showToast(e instanceof ApiError ? e.message : "删除失败，请重试", "error");
    }
  }

  function documentTitle(): string {
    return form.name.trim() === "" ? "参考资料" : form.name.trim();
  }

  function exportBlocksJson(): void {
    const file = exportDocumentJson(contentRef.current, documentTitle());
    downloadTextFile(file);
    useUiStore.getState().showToast(`已导出 ${file.fileName}`);
  }

  async function exportMarkdown(): Promise<void> {
    if (editorApi === null) return;
    const ok = await useUiStore.getState().confirm({
      title: "导出 markdown（有损）",
      description: `${MARKDOWN_LOSSY_NOTICE}。需要无损（可再导入）请改用「导出块 JSON」。`,
    });
    if (!ok) return;
    const file = exportDocumentMarkdown(contentRef.current, documentTitle(), (text) =>
      editorApi.toMarkdown(text),
    );
    downloadTextFile(file);
    useUiStore.getState().showToast(`已导出 ${file.fileName}（有损）`);
  }

  async function importFile(file: File): Promise<void> {
    if (editorApi === null) return;
    let text: string;
    try {
      text = await readTextFile(file);
    } catch {
      useUiStore.getState().showToast("导入失败：文件读取异常", "error");
      return;
    }
    const plan = planDocumentImport(file.name, text, (markdown) =>
      editorApi.parseMarkdown(markdown),
    );
    switch (plan.action) {
      case "error":
        useUiStore.getState().showToast(plan.message, "error");
        return;
      case "confirm-lossy": {
        const ok = await useUiStore.getState().confirm({
          title: "导入 markdown（有损）",
          description: `${markdownImportConfirmMessage(
            plan.unsupportedCount,
          )}；继续将用文件内容覆盖正文。需要无损请改用块 JSON。`,
        });
        if (!ok) return;
        break;
      }
      case "apply":
        break;
    }
    contentRef.current = plan.content;
    setContent(plan.content);
    setEditorEpoch((epoch) => epoch + 1);
    autosave.schedule(plan.content);
    useUiStore.getState().showToast(`已用 ${file.name} 覆盖正文`);
  }

  if (!draft && error !== null) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3">
        <ErrorBanner message={error} />
        <Button onClick={() => setReloadTick((t) => t + 1)}>重试</Button>
        <Button onClick={() => navigate("#/references")}>返回列表</Button>
      </div>
    );
  }

  if (!draft && detail === null) {
    return (
      <div className="space-y-3 p-4">
        <div className={cn(skeletonClass, "h-8 w-1/3")} />
        <div className={cn(skeletonClass, "h-64 w-full")} />
      </div>
    );
  }

  return (
    <section className="flex h-full min-h-0 flex-col">
      <PageHeader
        titleNode={
          <div className="flex min-w-0 items-center gap-2">
            {titleEditing ? (
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <input
                  autoComplete="off"
                  autoFocus
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void commitTitle();
                    } else if (e.key === "Escape") {
                      setTitleEditing(false);
                    }
                  }}
                  onBlur={() => void commitTitle()}
                  className="h-9 w-full min-w-0 rounded-md border border-border bg-card px-2 text-xl focus:border-primary focus:outline-none"
                  disabled={saving}
                />
                {nameError !== null && <FieldError>{nameError}</FieldError>}
              </div>
            ) : (
              <PageTitle onClick={() => setTitleEditing(true)} title="点击编辑标题">
                {form.name.trim() !== ""
                  ? form.name
                  : draft
                    ? "新建参考资料"
                    : (detail?.name ?? "参考资料")}
              </PageTitle>
            )}
            {!draft && referenceTypeLabel(form.type) !== "" && (
              <TypeChip className="shrink-0">{referenceTypeLabel(form.type)}</TypeChip>
            )}
          </div>
        }
        action={
          <>
            {!draft && (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".md,.markdown,.json,text/markdown,application/json"
                  className="hidden"
                  aria-label="选择要导入的参考资料文件"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (file !== undefined) void importFile(file);
                  }}
                />
                <Button disabled={editorApi === null} onClick={() => fileInputRef.current?.click()}>
                  <ImportOutlined className="text-sm" />
                  导入
                </Button>
                <Dropdown
                  disabled={editorApi === null}
                  trigger={["click"]}
                  menu={{
                    items: [
                      { key: "json", label: "导出块 JSON（无损）" },
                      { key: "markdown", label: "导出 markdown（有损）" },
                    ],
                    onClick: ({ key }) => {
                      if (key === "json") exportBlocksJson();
                      else void exportMarkdown();
                    },
                  }}
                >
                  <Button disabled={editorApi === null}>
                    <ExportOutlined className="text-sm" />
                    导出
                    <DownOutlined className="text-xs" />
                  </Button>
                </Dropdown>
              </>
            )}
            <Button onClick={() => setRelationOpen(true)} disabled={draft}>
              <LinkOutlined className="text-sm" />
              建立关联
            </Button>
            {!draft && (
              <Button danger onClick={handleDelete}>
                <DeleteOutlined className="text-sm" />
                删除
              </Button>
            )}
          </>
        }
        description={
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            {!draft && source !== "" && (
              <a
                href={/^https?:\/\//.test(source) ? source : undefined}
                target={/^https?:\/\//.test(source) ? "_blank" : undefined}
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-link hover:underline"
              >
                {source}
                {/^https?:\/\//.test(source) && <ExportOutlined className="text-xs" />}
              </a>
            )}
            {!draft && detail !== null && (
              <>
                <span>创建 {formatTime(detail.createdAt)}</span>
                <span>更新 {formatTime(detail.updatedAt)}</span>
              </>
            )}
            <SaveStatus state={displayedSaveState} savedAt={savedAt} />
          </div>
        }
      />

      {saveError !== null && (
        <ErrorBanner className="mb-3" message={saveError} onRetry={() => retryRef.current?.()} />
      )}

      <div className="flex min-h-0 flex-1 flex-col space-y-3 overflow-y-auto">
        <div className="flex items-start gap-2">
          <label className="mt-2 w-12 shrink-0 text-sm text-muted-foreground">分类</label>
          <div className="relative min-w-0 flex-1">
            <Input
              className="w-full"
              value={form.type}
              onChange={(e) => setForm((f) => ({ ...f, type: e.target.value }))}
              list="ref-detail-types"
              placeholder="如：素材摘抄、人物设定考据…（可自定义）"
              disabled={saving}
            />
            <datalist id="ref-detail-types">
              {typePool.map((t) => (
                <option key={t} value={t}>
                  {referenceTypeLabel(t)}
                </option>
              ))}
            </datalist>
          </div>
        </div>
        <div className="flex items-start gap-2">
          <label className="mt-2 w-12 shrink-0 text-sm text-muted-foreground">URL</label>
          <Input
            className="flex-1"
            value={form.url}
            onChange={(e) => setForm((f) => ({ ...f, url: e.target.value }))}
            placeholder="https://…（可选，外源链接才填）"
            disabled={saving}
          />
        </div>
        <div className="flex items-start gap-2">
          <label className="mt-2 w-12 shrink-0 text-sm text-muted-foreground">标签</label>
          <div className="relative min-w-0 flex-1">
            <Input
              className="w-full"
              value={form.tagsInput}
              onChange={(e) => setForm((f) => ({ ...f, tagsInput: e.target.value }))}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  !e.nativeEvent.isComposing &&
                  form.tagsInput.trim() !== ""
                ) {
                  e.preventDefault();
                  setForm((f) => ({ ...f, tagsInput: `${f.tagsInput},` }));
                }
              }}
              list="ref-detail-tags"
              placeholder="逗号分隔，如：五行, 设定"
              disabled={saving}
            />
            <datalist id="ref-detail-tags">
              {tagPool.map((t) => (
                <option key={t} value={t} />
              ))}
            </datalist>
            <TagSuggest
              suggestions={tagSuggestions}
              visible={form.tagsInput.trim() !== ""}
              onPick={(t) =>
                setForm((f) => ({ ...f, tagsInput: applyTagSuggestion(f.tagsInput, t) }))
              }
            />
          </div>
        </div>
        <div className="flex flex-1 min-h-0 gap-2">
          <label className="mt-2 w-12 shrink-0 text-sm text-muted-foreground">正文</label>
          <div className="flex min-w-0 flex-1 flex-col">
            <DocumentEditor
              key={editorEpoch}
              initialContent={content}
              onChange={handleEditorChange}
              onReady={setEditorApi}
              save={draft ? undefined : { onSave: () => void handleSave(), saving }}
            />
          </div>
        </div>
        {formError !== null && <SaveError>{formError}</SaveError>}
        {draft && (
          <div className="flex justify-end gap-1.5 pt-1">
            <Button onClick={() => navigate("#/references")} disabled={saving}>
              取消
            </Button>
            <Button type="primary" onClick={handleSave} disabled={saving}>
              {saving && <LoadingOutlined className="text-sm" spin />}
              创建
            </Button>
          </div>
        )}
      </div>

      {relationOpen && detail !== null && (
        <CreateRelationDialog
          source={{ type: "reference", id: detail.id, name: detail.name } as RelationSource}
          onCreated={() => {
            setRelationOpen(false);
            useUiStore.getState().showToast("已建立关联");
          }}
          onClose={() => setRelationOpen(false)}
        />
      )}
    </section>
  );
}

function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, "0");
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return sameYear
    ? `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
    : `${pad(d.getFullYear() % 100)}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
