import { useState, type FormEvent } from "react";
import { Input } from "antd";
import { updateRelationMeta, type RelationSummaryItem } from "../../lib/api";
import { useDialogSubmit } from "../../hooks/use-dialog-submit";
import { useUiStore } from "../../stores/ui";
import {
  RELATION_DESCRIPTION_MAX,
  RELATION_LABEL_MAX,
  buildRelationMetadataPayload,
  relationMetadataDraft,
  type RelationMetadataDraft,
} from "../../lib/relation-metadata";

const FIELD_CLASS = "flex flex-col gap-1";
const FIELD_LABEL_CLASS = "text-sm font-medium text-foreground";

export function useRelationMetadataSubmit(
  relation: RelationSummaryItem,
  successText: string,
  onSaved: () => void | Promise<void>,
  onClose: () => void,
) {
  const [draft, setDraft] = useState<RelationMetadataDraft>(() =>
    relationMetadataDraft(relation.metadata),
  );
  const { error, submitting, run } = useDialogSubmit("保存失败，请重试");

  async function handleSubmit(e: FormEvent): Promise<void> {
    e.preventDefault();
    await run(async () => {
      await updateRelationMeta(relation.id, buildRelationMetadataPayload(relation.metadata, draft));
      useUiStore.getState().showToast(successText);
      await onSaved();
      onClose();
    });
  }

  return { draft, setDraft, error, submitting, handleSubmit };
}

export function RelationMetadataForm({
  value,
  onChange,
}: {
  value: RelationMetadataDraft;
  onChange: (value: RelationMetadataDraft) => void;
}) {
  return (
    <div className="flex flex-col gap-3">
      <div className={FIELD_CLASS}>
        <p className={FIELD_LABEL_CLASS}>短标签</p>
        <Input
          aria-label="短标签"
          value={value.label}
          maxLength={RELATION_LABEL_MAX}
          showCount
          placeholder="画布连线上显示，可留空"
          onChange={(e) => onChange({ ...value, label: e.target.value })}
        />
      </div>
      <div className={FIELD_CLASS}>
        <p className={FIELD_LABEL_CLASS}>说明</p>
        <Input.TextArea
          aria-label="说明"
          rows={4}
          value={value.description}
          maxLength={RELATION_DESCRIPTION_MAX}
          showCount
          placeholder="这段关系的来龙去脉，可留空"
          onChange={(e) => onChange({ ...value, description: e.target.value })}
        />
      </div>
    </div>
  );
}
