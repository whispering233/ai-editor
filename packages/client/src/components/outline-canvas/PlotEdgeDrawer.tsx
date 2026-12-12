import { useState, type FormEvent } from "react";
import { Button, Drawer } from "antd";
import { ApiError, updateRelationMeta, type RelationSummaryItem } from "../../lib/api";
import {
  buildRelationMetadataPayload,
  relationMetadataDraft,
  type RelationMetadataDraft,
} from "../../lib/relation-metadata";
import { useUiStore } from "../../stores/ui";
import { RelationMetadataForm } from "../entity/relation-metadata-form";
import { FieldError } from "@/components/ui/field-error";

const DRAWER_WIDTH = 360;

export function PlotEdgeDrawer({
  relation,
  headline,
  onSaved,
  onRequestDelete,
  onClose,
}: {
  relation: RelationSummaryItem;
  headline: string;
  onSaved: () => Promise<void>;
  onRequestDelete: () => void;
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
      useUiStore.getState().showToast("已保存连线");
      await onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "保存失败，请重试");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Drawer
      open
      placement="right"
      size={DRAWER_WIDTH}
      zIndex={40}
      title="编辑连线"
      onClose={onClose}
      footer={
        <div className="flex items-center justify-between">
          <Button color="danger" variant="text" onClick={onRequestDelete}>
            删除连线
          </Button>
          <Button type="primary" htmlType="submit" form="plot-edge-form" loading={submitting}>
            保存
          </Button>
        </div>
      }
    >
      <p className="mb-3 text-sm text-muted-foreground">{headline}</p>
      <form id="plot-edge-form" onSubmit={handleSubmit} className="flex flex-col gap-3">
        <RelationMetadataForm value={draft} onChange={setDraft} />
        {error !== null && <FieldError>{error}</FieldError>}
      </form>
    </Drawer>
  );
}
