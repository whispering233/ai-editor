import { useEffect, useMemo, useRef, useState } from "react";
import { ErrorBanner } from "@/components/ui/error-banner";
import type { MouseEvent } from "react";
import { DEFAULT_REFERENCE_TYPE, MAX_ENTITY_LIST_LIMIT } from "@whispering233/ai-editor-shared";
import type { EntitySummary } from "@whispering233/ai-editor-shared";
import { Button, Input, Select, Skeleton } from "antd";
import { PageHeader } from "@/components/ui/page-header";
import { TagChip, TypeChip } from "@/components/ui/tag-chip";
import { EmptyState } from "@/components/ui/empty-state";
import {
  DeleteOutlined,
  ExportOutlined,
  FileTextOutlined,
  ImportOutlined,
  SearchOutlined,
} from "@ant-design/icons";
import { createEntity, deleteEntity, listEntities, updateEntity } from "../lib/api";
import { ApiError } from "../lib/api";
import { markdownImportConfirmMessage, readTextFile } from "../lib/document-io";
import { planReferenceImport, referenceSource, referenceTypeLabel } from "../lib/reference";
import { navigate } from "../hooks/use-route";
import { useSaveShortcut } from "../lib/save-shortcut";
import { useDataRefresh } from "../hooks/use-data-refresh";
import { useProjectStore } from "../stores/project";
import { useUiStore } from "../stores/ui";
import { RowContextMenu } from "../components/entity/row-context-menu";
import { DocumentEditor, type DocumentEditorApi } from "../components/blocknote/document-editor";

export default function ReferenceList() {
  const config = useProjectStore((s) => s.config);
  const [items, setItems] = useState<EntitySummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  useDataRefresh(() => setReloadTick((t) => t + 1));

  const [keyword, setKeyword] = useState("");
  const [activeType, setActiveType] = useState<string | "all">("all");
  const [activeTag, setActiveTag] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [importArmed, setImportArmed] = useState(false);
  const [editorApi, setEditorApi] = useState<DocumentEditorApi | null>(null);

  async function importMarkdown(file: File): Promise<void> {
    if (editorApi === null) {
      useUiStore.getState().showToast("编辑器未就绪，请重试", "error");
      return;
    }
    let text: string;
    try {
      text = await readTextFile(file);
    } catch {
      useUiStore.getState().showToast("导入失败：文件读取异常", "error");
      return;
    }
    const plan = planReferenceImport(file.name, text, (markdown) =>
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
          )}；继续将用文件内容新建参考资料。需要无损请改用块 JSON 导入。`,
        });
        if (!ok) return;
        break;
      }
      case "apply":
        break;
    }
    try {
      const created = await createEntity("reference", {
        name: plan.name,
        data: { type: DEFAULT_REFERENCE_TYPE, content: plan.content },
      });
      useUiStore.getState().showToast(`已从《${file.name}》新建参考资料《${plan.name}》`);
      useUiStore.getState().notifyDataChanged();
      navigate(`#/references/${created.id}`);
    } catch (e) {
      useUiStore
        .getState()
        .showToast(e instanceof ApiError ? e.message : "创建失败，请重试", "error");
    }
  }

  useEffect(() => {
    let cancelled = false;
    setItems(null);
    setError(null);
    listEntities("reference", { limit: MAX_ENTITY_LIST_LIMIT })
      .then((res) => {
        if (!cancelled) setItems(res.items);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof ApiError ? e.message : "加载失败，请重试");
      });
    return () => {
      cancelled = true;
    };
  }, [reloadTick]);

  const tagPool = useMemo(() => {
    const set = new Set<string>();
    for (const it of items ?? []) {
      const tags = it.summary?.tags;
      if (Array.isArray(tags))
        for (const t of tags) if (typeof t === "string" && t !== "") set.add(t);
    }
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [items]);

  const typePool = useMemo(() => {
    const set = new Set<string>();
    for (const it of items ?? []) {
      const t = it.summary?.type;
      if (typeof t === "string" && t !== "") set.add(t);
    }
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [items]);

  const visible = useMemo(() => {
    if (items === null) return null;
    const kw = keyword.trim().toLowerCase();
    return items
      .filter((it) => {
        if (activeType !== "all" && it.summary?.type !== activeType) return false;
        if (activeTag !== null && !Array.isArray(it.summary?.tags)) return false;
        if (activeTag !== null && !(it.summary?.tags as string[]).includes(activeTag)) return false;
        if (kw !== "") {
          const name = it.name.toLowerCase();
          const content =
            typeof it.summary?.content === "string"
              ? (it.summary.content as string).toLowerCase()
              : "";
          if (!name.includes(kw) && !content.includes(kw)) return false;
        }
        return true;
      })
      .sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
  }, [items, keyword, activeType, activeTag]);

  async function handleRename(id: string, name: string) {
    try {
      await updateEntity("reference", id, { name });
      useUiStore.getState().notifyDataChanged();
      setReloadTick((t) => t + 1);
    } catch (e) {
      useUiStore
        .getState()
        .showToast(e instanceof ApiError ? e.message : "保存失败，请重试", "error");
      throw e;
    }
  }

  async function handleDelete(item: EntitySummary) {
    try {
      await deleteEntity("reference", item.id);
      useUiStore
        .getState()
        .showToast(`已移入回收站：《${item.name}》，可随时还原；推送到云端后，另一台也会同步删除`);
      setReloadTick((t) => t + 1);
    } catch (e) {
      useUiStore
        .getState()
        .showToast(e instanceof ApiError ? e.message : "删除失败，请重试", "error");
    }
  }

  const disabled = config === null;

  const headerControls = (
    <>
      <div className="w-48">
        <Input
          prefix={<SearchOutlined />}
          allowClear
          placeholder="搜索标题 / 内容摘要…"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
        />
      </div>
      <Select
        className="w-32"
        popupMatchSelectWidth={false}
        value={activeType}
        onChange={(value) => setActiveType(value === "all" ? "all" : String(value))}
        options={[
          { value: "all", label: "全部分类" },
          ...typePool.map((t) => ({ value: t, label: referenceTypeLabel(t) })),
        ]}
      />
      <Select
        className="w-32"
        popupMatchSelectWidth={false}
        value={activeTag ?? ""}
        onChange={(value) => setActiveTag(value === "" ? null : String(value))}
        options={[
          { value: "", label: "全部标签" },
          ...tagPool.map((t) => ({ value: t, label: t })),
        ]}
      />
      <span
        className="ml-auto flex items-center gap-2"
        title={disabled ? "请先打开项目" : undefined}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".md,.markdown,text/markdown"
          className="hidden"
          aria-label="选择要导入的 md 文件（新建参考资料）"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file !== undefined) void importMarkdown(file);
          }}
        />
        <Button
          disabled={disabled}
          icon={<ImportOutlined />}
          title="把一个 markdown 文件新建为参考资料（frontmatter title 作名称）"
          onClick={() => {
            setImportArmed(true);
            fileInputRef.current?.click();
          }}
        >
          导入 md 新建
        </Button>
        <Button
          type="primary"
          disabled={disabled}
          onClick={() => navigate("#/references/new")}
          icon={<FileTextOutlined />}
        >
          新建
        </Button>
      </span>
    </>
  );

  return (
    <section className="flex h-full min-h-0 flex-col">
      <PageHeader title="参考资料" controls={headerControls} />

      {importArmed && (
        <div className="hidden" aria-hidden="true">
          <DocumentEditor initialContent="" onChange={() => {}} onReady={setEditorApi} />
        </div>
      )}

      {error !== null && (
        <ErrorBanner
          className="mb-2"
          message={error}
          onRetry={() => setReloadTick((t) => t + 1)}
        />
      )}

      <div className="min-h-0 flex-1 overflow-y-auto">
        {items === null ? (
          <div className="space-y-2">
            <Skeleton active title={false} paragraph={{ rows: 3 }} />
          </div>
        ) : visible === null || visible.length === 0 ? (
          <EmptyState
            padding="sm"
            action={
              keyword !== "" || activeType !== "all" || activeTag !== null ? (
                <Button
                  onClick={() => {
                    setKeyword("");
                    setActiveType("all");
                    setActiveTag(null);
                  }}
                >
                  清空筛选
                </Button>
              ) : undefined
            }
          >
            {keyword !== "" || activeType !== "all" || activeTag !== null
              ? "未找到匹配的参考资料——换个关键词或清空筛选条件试试"
              : "还没有参考资料，先新建一条——把书籍摘抄、灵感记录、写作理论保存到这里，AI 创作顾问会参考它们给出建议"}
          </EmptyState>
        ) : (
          <div className="overflow-hidden rounded-lg border border-border">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-border bg-muted/50 text-xs text-muted-foreground/70">
                  <th className="px-3 py-2 font-normal">标题</th>
                  <th className="px-3 py-2 font-normal">分类</th>
                  <th className="px-3 py-2 font-normal">标签</th>
                  <th className="px-3 py-2 font-normal">来源</th>
                  <th className="w-10 px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {visible.map((it) => (
                  <RefRow
                    key={it.id}
                    item={it}
                    onRename={handleRename}
                    onDelete={handleDelete}
                    onGoto={() => navigate(`#/references/${it.id}`)}
                    onRelationCreated={() => setReloadTick((t) => t + 1)}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}

interface RefRowProps {
  item: EntitySummary;
  onRename: (id: string, name: string) => Promise<void>;
  onDelete: (item: EntitySummary) => void;
  onGoto: () => void;
  onRelationCreated: () => void;
}

function RefRow({ item, onRename, onDelete, onGoto, onRelationCreated }: RefRowProps) {
  const type = (item.summary?.type as string | undefined) ?? DEFAULT_REFERENCE_TYPE;
  const tags = Array.isArray(item.summary?.tags)
    ? (item.summary?.tags as string[]).filter((t): t is string => typeof t === "string" && t !== "")
    : [];
  const source = referenceSource(item.summary);

  const [editing, setEditing] = useState(false);
  const [nameValue, setNameValue] = useState("");
  const [saving, setSaving] = useState(false);

  useSaveShortcut(() => commitEdit(), editing);

  function startEdit() {
    setNameValue(item.name);
    setEditing(true);
  }

  async function commitEdit() {
    if (saving) return;
    const name = nameValue.trim();
    if (name === "" || name === item.name) {
      setEditing(false);
      return;
    }
    setSaving(true);
    try {
      await onRename(item.id, name);
      setEditing(false);
    } catch {
      return false;
    } finally {
      setSaving(false);
    }
  }

  function handleRowClick(e: MouseEvent<HTMLDivElement>) {
    if ((e.target as HTMLElement).closest("button, input, a")) return;
    if (editing) return;
    onGoto();
  }

  return (
    <RowContextMenu
      focus={{ focus_entity_type: "reference", focus_entity_id: item.id }}
      source={{ type: "reference", id: item.id, name: item.name }}
      onCreated={onRelationCreated}
      trigger={
        <tr
          className="group cursor-default border-b border-border/50 transition-colors last:border-0 hover:bg-muted"
          onClick={handleRowClick}
          title="单击查看详情"
        />
      }
    >
      <td className="max-w-56 px-3 py-2">
        {editing ? (
          <Input
            autoComplete="off"
            autoFocus
            size="small"
            value={nameValue}
            onChange={(e) => setNameValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void commitEdit();
              } else if (e.key === "Escape") {
                setEditing(false);
              }
            }}
            onBlur={() => void commitEdit()}
            disabled={saving}
          />
        ) : (
          <button
            type="button"
            onClick={startEdit}
            className="block w-full cursor-text truncate text-left text-sm font-medium text-foreground hover:underline"
            title="点击编辑标题"
          >
            {item.name}
          </button>
        )}
      </td>
      <td className="max-w-28 px-3 py-2">
        {referenceTypeLabel(type) !== "" && (
          <TypeChip className="max-w-full truncate">{referenceTypeLabel(type)}</TypeChip>
        )}
      </td>
      <td className="px-3 py-2">
        {tags.length > 0 && (
          <div className="flex flex-wrap items-center gap-1">
            {tags.map((t) => (
              <TagChip key={t}>{t}</TagChip>
            ))}
          </div>
        )}
      </td>
      <td className="max-w-44 px-3 py-2">
        {source !== "" &&
          (/^https?:\/\//.test(source) ? (
            <a
              href={source}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex max-w-full items-center gap-1 text-xs text-link hover:underline"
              title={source}
            >
              <span className="truncate">{source}</span>
              <ExportOutlined className="shrink-0" />
            </a>
          ) : (
            <span className="block truncate text-xs text-muted-foreground" title={source}>
              {source}
            </span>
          ))}
      </td>
      <td className="w-10 px-2 py-2 text-right">
        <Button
          color="default"
          variant="text"
          onClick={() => onDelete(item)}
          aria-label="删除"
          title="移入回收站"
          icon={<DeleteOutlined />}
        />
      </td>
    </RowContextMenu>
  );
}
