import { useMemo, useState } from "react";
import { DeleteOutlined } from "@ant-design/icons";
import { Button } from "antd";
import type { EntityDetailRes, RelationSummaryItem } from "../../lib/api";
import { deleteRelation } from "../../lib/api";
import {
  buildCharacterRelationGroups,
  buildOtherRelationRows,
  characterRelationDeleteDescription,
  INTER_CHARACTER_RELATION_TYPES,
  partitionCharacterRelations,
  relationEndpointHref,
  type CharacterRelationGroup,
  type CharacterRelationRow,
} from "../../lib/character-relations";
import { relationTypeLabel } from "../../lib/entity-detail";
import { CreateRelationDialog } from "../entity/create-relation-dialog";
import { ConfirmDialog } from "../outline/dialogs";
import { SectionCard } from "../ui/section-card";
import { TypeChip } from "../ui/tag-chip";
import { useUiStore } from "../../stores/ui";

export type CharacterRelationsPane = "network" | "other";

function directionArrow(direction: CharacterRelationRow["direction"]): string {
  return direction === "in" ? "←" : "→";
}

function RelationNote({ note }: { note: string | null }) {
  if (note === null) return null;
  return <p className="mt-0.5 truncate text-xs text-muted-foreground">{note}</p>;
}

function RelationOtherName({ row }: { row: CharacterRelationRow }) {
  const href = relationEndpointHref(row.other.type, row.other.id);
  if (href === null) return <span className="truncate text-foreground">{row.other.name}</span>;
  return (
    <a href={href} title={`打开「${row.other.name}」`} className="truncate text-link">
      {row.other.name}
    </a>
  );
}

function RelationRow({
  row,
  withType,
  onDelete,
}: {
  row: CharacterRelationRow;
  withType: boolean;
  onDelete: (row: CharacterRelationRow) => void;
}) {
  const label = relationTypeLabel(row.relationType);
  return (
    <li className="flex items-start gap-2 border-b border-border/50 py-2 text-sm last:border-b-0">
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <RelationOtherName row={row} />
          {withType ? (
            <TypeChip className="shrink-0">
              {label} {directionArrow(row.direction)}
            </TypeChip>
          ) : row.direction === "both" ? (
            <TypeChip className="shrink-0">双向</TypeChip>
          ) : (
            <span
              title={row.direction === "in" ? "对方 → 本角色" : "本角色 → 对方"}
              className="shrink-0 text-xs text-muted-foreground"
            >
              {directionArrow(row.direction)}
            </span>
          )}
        </span>
        <RelationNote note={row.note} />
      </span>
      <Button
        color="danger"
        variant="text"
        size="small"
        className="shrink-0"
        title="删除关系"
        aria-label={`删除与「${row.other.name}」的${label}关系`}
        icon={<DeleteOutlined className="text-sm" />}
        onClick={() => onDelete(row)}
      />
    </li>
  );
}

export interface CharacterRelationsViewProps {
  pane: CharacterRelationsPane;
  groups: CharacterRelationGroup[];
  otherRows: CharacterRelationRow[];
  onAddCharacterRelation: () => void;
  onAddOtherRelation: () => void;
  onDeleteRow: (row: CharacterRelationRow) => void;
}

export function CharacterRelationsView({
  pane,
  groups,
  otherRows,
  onAddCharacterRelation,
  onAddOtherRelation,
  onDeleteRow,
}: CharacterRelationsViewProps) {
  if (pane === "network") {
    return (
      <SectionCard>
        <div className="mb-1 flex justify-end">
          <Button onClick={onAddCharacterRelation}>+ 添加人物关系</Button>
        </div>
        {groups.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground/70">
            还没有人物关系，添加一条
          </p>
        ) : (
          groups.map((group) => (
            <div key={group.relationType}>
              <p className="mt-3 mb-1 text-xs text-muted-foreground first:mt-0">
                {`${relationTypeLabel(group.relationType)} · ${group.rows.length}`}
              </p>
              <ul>
                {group.rows.map((row) => (
                  <RelationRow key={row.key} row={row} withType={false} onDelete={onDeleteRow} />
                ))}
              </ul>
            </div>
          ))
        )}
      </SectionCard>
    );
  }

  return (
    <SectionCard>
      <div className="mb-1 flex justify-end">
        <Button onClick={onAddOtherRelation}>+ 添加关联</Button>
      </div>
      {otherRows.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground/70">
          暂无其他关联（出现于 / 所属 / 拥有 / 掌握…）
        </p>
      ) : (
        <ul>
          {otherRows.map((row) => (
            <RelationRow key={row.key} row={row} withType onDelete={onDeleteRow} />
          ))}
        </ul>
      )}
    </SectionCard>
  );
}

export function CharacterRelations({
  detail,
  onChanged,
  pane,
}: {
  detail: EntityDetailRes;
  onChanged: () => void;
  pane: CharacterRelationsPane;
}) {
  const [networkDialogOpen, setNetworkDialogOpen] = useState(false);
  const [otherDialogOpen, setOtherDialogOpen] = useState(false);
  const [deleteRow, setDeleteRow] = useState<CharacterRelationRow | null>(null);

  const self = useMemo(
    () => ({ selfId: detail.id, selfName: detail.name }),
    [detail.id, detail.name],
  );
  const relations: readonly RelationSummaryItem[] = detail.relations;
  const partition = useMemo(
    () => partitionCharacterRelations(relations, self),
    [relations, self],
  );
  const groups = useMemo(
    () => buildCharacterRelationGroups(partition.network, self),
    [partition.network, self],
  );
  const otherRows = useMemo(
    () => buildOtherRelationRows(partition.other, self),
    [partition.other, self],
  );

  async function handleDelete() {
    if (deleteRow === null) return;
    await deleteRelation(deleteRow.relationId);
    useUiStore.getState().showToast("已删除关系");
    setDeleteRow(null);
    onChanged();
  }

  return (
    <>
      <CharacterRelationsView
        pane={pane}
        groups={groups}
        otherRows={otherRows}
        onAddCharacterRelation={() => setNetworkDialogOpen(true)}
        onAddOtherRelation={() => setOtherDialogOpen(true)}
        onDeleteRow={setDeleteRow}
      />

      {networkDialogOpen && (
        <CreateRelationDialog
          source={{ type: "character", id: detail.id, name: detail.name }}
          lockTargetType="character"
          relationTypes={INTER_CHARACTER_RELATION_TYPES}
          onCreated={() => {
            setNetworkDialogOpen(false);
            onChanged();
          }}
          onClose={() => setNetworkDialogOpen(false)}
        />
      )}

      {otherDialogOpen && (
        <CreateRelationDialog
          source={{ type: "character", id: detail.id, name: detail.name }}
          onCreated={() => {
            setOtherDialogOpen(false);
            onChanged();
          }}
          onClose={() => setOtherDialogOpen(false)}
        />
      )}

      {deleteRow !== null && (
        <ConfirmDialog
          title="删除关系"
          description={characterRelationDeleteDescription(deleteRow, detail.name)}
          confirmLabel="删除"
          danger
          onConfirm={handleDelete}
          onClose={() => setDeleteRow(null)}
        />
      )}
    </>
  );
}
