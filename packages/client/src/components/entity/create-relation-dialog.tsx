import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { AutoComplete, Button, Select } from "antd";
import { ENTITY_TYPE_LABELS, ENTITY_TYPES } from "@whispering233/ai-editor-shared";
import type { EntitySummary, EntityType, RelationEndpointRef } from "@whispering233/ai-editor-shared";
import {
  ApiError,
  createRelation,
  listEntities,
  listRelations,
  type CreateRelationBody,
  type OutlineNodeType,
} from "../../lib/api";
import { findNode, flattenTree } from "../../lib/outline-tree";
import {
  customRelationTypeUsages,
  dialogRelationTypeOptions,
  relationEndpointError,
  relationSubmitError,
  relationTypeInputOptions,
  resolveRelationTypeInput,
} from "../../lib/relation-types";
import type { RelationTypeUsage } from "../../lib/relation-types";
import { useProjectStore } from "../../stores/project";
import { useUiStore } from "../../stores/ui";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SaveError } from "@/components/ui/save-error";

function filterByLabel(input: string, option?: { label?: unknown }): boolean {
  return String(option?.label ?? "").toLowerCase().includes(input.toLowerCase());
}

export type RelationSource =
  | { type: EntityType; id: string; name: string }
  | { type: "outline_node"; id: string; name: string; nodeType: OutlineNodeType };

export function CreateRelationDialog({
  source,
  lockTargetType,
  relationTypes,
  onCreated,
  onClose,
}: {
  source: RelationSource | null;
  lockTargetType?: EntityType;
  relationTypes?: readonly string[];
  onCreated: () => void | Promise<void>;
  onClose: () => void;
}) {
  const outline = useProjectStore((s) => s.outline);
  const [customUsages, setCustomUsages] = useState<RelationTypeUsage[]>([]);
  const [sourceType, setSourceType] = useState<EntityType>("character");
  const [sourceEntities, setSourceEntities] = useState<EntitySummary[] | null>(null);
  const [sourceId, setSourceId] = useState("");
  const [otherType, setOtherType] = useState<EntityType | "outline_node">(
    lockTargetType ?? "character",
  );
  const [otherEntities, setOtherEntities] = useState<EntitySummary[] | null>(null);
  const [otherId, setOtherId] = useState("");
  const endpointFrom: RelationEndpointRef =
    source === null
      ? { type: sourceType }
      : source.type === "outline_node"
        ? { type: "outline_node", nodeType: source.nodeType }
        : { type: source.type };
  const otherNode = otherType === "outline_node" && otherId !== ""
    ? findNode(outline?.children ?? [], otherId)
    : null;
  const endpointTo: RelationEndpointRef = otherNode
    ? { type: "outline_node", nodeType: otherNode.type }
    : { type: otherType };
  const typeOptions = relationTypes ?? dialogRelationTypeOptions(endpointFrom, endpointTo);
  const [relationTypeText, setRelationTypeText] = useState<string>(
    () => relationTypeInputOptions(typeOptions, [])[0]?.value ?? "",
  );
  const endpointKey = `${endpointFrom.type}:${endpointFrom.nodeType ?? ""}→${endpointTo.type}:${endpointTo.nodeType ?? ""}`;
  useEffect(() => {
    setError(null);
    setRelationTypeText((current) =>
      current !== "" &&
      relationEndpointError(resolveRelationTypeInput(current), endpointFrom, endpointTo) !== null
        ? ""
        : current,
    );
  }, [endpointKey]);
  const [relationTypeSearch, setRelationTypeSearch] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    listRelations({ depth: 1 })
      .then((res) => {
        if (!cancelled) setCustomUsages(customRelationTypeUsages(res.relations));
      })
      .catch(() => {
        if (!cancelled) setCustomUsages([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (source) return;
    setSourceId("");
    setSourceEntities(null);
    listEntities(sourceType, { limit: 100 })
      .then((res) => setSourceEntities(res.items))
      .catch(() => setSourceEntities([]));
  }, [source, sourceType]);

  useEffect(() => {
    setOtherId("");
    if (otherType === "outline_node") {
      setOtherEntities(null);
      return;
    }
    setOtherEntities(null);
    listEntities(otherType, { limit: 100 })
      .then((res) => setOtherEntities(res.items))
      .catch(() => setOtherEntities([]));
  }, [otherType]);

  const outlineOptions = flattenTree(outline?.children ?? []);
  const relationTypeOptions = relationTypeInputOptions(typeOptions, customUsages);
  const relationType = resolveRelationTypeInput(relationTypeText);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!source && !sourceId) {
      setError("请选择源实体");
      return;
    }
    if (!otherId) {
      setError("请选择关联对象");
      return;
    }
    const submitError = relationSubmitError(relationType, endpointFrom, endpointTo);
    if (submitError !== null) {
      setError(submitError);
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const body: CreateRelationBody = {
        source_type: source ? source.type : sourceType,
        source_id: source ? source.id : sourceId,
        target_type: otherType,
        target_id: otherId,
        relation_type: relationType,
      };
      await createRelation(body);
      useUiStore.getState().showToast("已建立关系");
      await onCreated();
      onClose();
    } catch (err) {
      if (err instanceof ApiError && err.code === "RELATION_EXISTS") {
        setError("这条关系已经存在");
      } else {
        setError(err instanceof ApiError ? err.message : "创建失败，请重试");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent width="2xl">
        <DialogHeader>
          <DialogTitle>新增关联</DialogTitle>
        </DialogHeader>
        <form id="create-relation-form" onSubmit={handleSubmit} className="flex flex-col gap-3">
          <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-[1fr_auto_1fr]">
            <div className="flex flex-col gap-2">
              <p className="text-sm font-medium text-foreground">源实体</p>
              {source ? (
                <div
                  title={source.name}
                  className="min-w-0 truncate rounded-md border border-border bg-muted/40 px-3 py-1.5 text-sm text-foreground"
                >
                  {source.type === "outline_node" ? "本节点" : "本实体"}：{source.name}
                </div>
              ) : (
                <>
                  <Select
                    className="w-full"
                    value={sourceType}
                    onChange={(value) => setSourceType(value as EntityType)}
                    options={ENTITY_TYPES.map((t) => ({ value: t, label: ENTITY_TYPE_LABELS[t] }))}
                  />
                  <Select
                    className="w-full"
                    value={sourceId}
                    onChange={(value) => setSourceId(value)}
                    options={[
                      { value: "", label: `选择${ENTITY_TYPE_LABELS[sourceType]}…` },
                      ...(sourceEntities ?? []).map((it) => ({ value: it.id, label: it.name })),
                    ]}
                  />
                </>
              )}
            </div>
            <div className="flex flex-col gap-2 sm:w-44">
              <p className="text-sm font-medium text-foreground">关系类型</p>
              <AutoComplete
                className="w-full"
                aria-label="关系类型"
                value={relationTypeText}
                searchValue={relationTypeSearch ?? undefined}
                onSearch={(text) => setRelationTypeSearch(text)}
                onOpenChange={(open) => {
                  if (open) {
                    setRelationTypeSearch("");
                    return;
                  }
                  setRelationTypeText((current) => {
                    const typed = relationTypeSearch;
                    return typed !== null && typed.trim() !== "" ? typed : current;
                  });
                  setRelationTypeSearch(null);
                }}
                onChange={(value) => {
                  setRelationTypeText(value ?? "");
                  setRelationTypeSearch(null);
                }}
                options={relationTypeOptions}
                filterOption={filterByLabel}
                notFoundContent={`将新建『${relationTypeSearch ?? relationTypeText}』`}
                popupMatchSelectWidth={false}
              />
              <span
                aria-hidden="true"
                className="mt-auto pb-1 text-center text-xl leading-none text-muted-foreground select-none"
              >
                →
              </span>
            </div>
            <div className="flex flex-col gap-2">
              <p className="text-sm font-medium text-foreground">目标实体</p>
              {lockTargetType === undefined ? (
                <Select
                  className="w-full"
                  value={otherType}
                  onChange={(value) => setOtherType(value as EntityType | "outline_node")}
                  options={[
                    { value: "character", label: "人物" },
                    { value: "setting", label: "设定" },
                    { value: "location", label: "地点" },
                    { value: "hook", label: "伏笔" },
                    { value: "outline_node", label: "大纲节点" },
                  ]}
                />
              ) : (
                <div className="min-w-0 truncate rounded-md border border-border bg-muted/40 px-3 py-1.5 text-sm text-foreground">
                  {ENTITY_TYPE_LABELS[lockTargetType]}
                </div>
              )}
              {otherType === "outline_node" ? (
                <Select
                  className="w-full"
                  value={otherId}
                  onChange={(value) => setOtherId(value)}
                  options={[
                    { value: "", label: "选择大纲节点…" },
                    ...outlineOptions.map((o) => ({
                      value: o.id,
                      label: `${`　`.repeat(o.depth)}${o.label}`,
                    })),
                  ]}
                />
              ) : (
                <Select
                  className="w-full"
                  value={otherId}
                  onChange={(value) => setOtherId(value)}
                  options={[
                    { value: "", label: `选择${ENTITY_TYPE_LABELS[otherType]}…` },
                    ...(otherEntities ?? []).map((it) => ({ value: it.id, label: it.name })),
                  ]}
                />
              )}
            </div>
          </div>
          {error && <SaveError>{error}</SaveError>}
        </form>
        <DialogFooter>
          <Button onClick={onClose} disabled={submitting}>
            取消
          </Button>
          <Button
            type="primary"
            htmlType="submit"
            form="create-relation-form"
            disabled={submitting}
          >
            建立
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
