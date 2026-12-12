import { useState, type FormEvent } from "react";
import { Button } from "antd";
import { ApiError, updateRelationMeta, type RelationSummaryItem } from "../../lib/api";
import { relationTypeLabel } from "../../lib/entity-detail";
import {
  buildRelationMetadataPayload,
  relationMetadataDraft,
  type RelationMetadataDraft,
} from "../../lib/relation-metadata";
import { useUiStore } from "../../stores/ui";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { RelationMetadataForm } from "./relation-metadata-form";
import { FieldError } from "@/components/ui/field-error";

function endpointName(r: RelationSummaryItem, side: "source" | "target"): string {
  const name = side === "source" ? r.sourceName : r.targetName;
  const id = side === "source" ? r.sourceId : r.targetId;
  return name ?? id;
}

export function EditRelationDialog({
  relation,
  onSaved,
  onClose,
}: {
  relation: RelationSummaryItem;
  onSaved: () => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<RelationMetadataDraft>(() =>
    relationMetadataDraft(relation.metadata),
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent): Promise<void> {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await updateRelationMeta(
        relation.id,
        buildRelationMetadataPayload(relation.metadata, draft),
      );
      useUiStore.getState().showToast("已保存关系说明");
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "保存失败，请重试");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent width="lg">
        <DialogHeader>
          <DialogTitle>编辑关系说明</DialogTitle>
          <DialogDescription>
            {endpointName(relation, "source")} {relationTypeLabel(relation.relationType)} →{" "}
            {endpointName(relation, "target")}
          </DialogDescription>
        </DialogHeader>
        <form id="edit-relation-meta-form" onSubmit={handleSubmit} className="flex flex-col gap-3">
          <RelationMetadataForm value={draft} onChange={setDraft} />
          {error !== null && <FieldError>{error}</FieldError>}
          <DialogFooter>
            <Button onClick={onClose} disabled={submitting}>
              取消
            </Button>
            <Button type="primary" htmlType="submit" loading={submitting}>
              保存
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
