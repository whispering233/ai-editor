import { listRelations } from "./api";
import { buildNodeHookMarks, HOOK_MARK_TYPES, type NodeHookMark } from "./outline-hooks";

export async function loadHookMarks(): Promise<Map<string, NodeHookMark[]>> {
  const groups = await Promise.all(
    HOOK_MARK_TYPES.map((relationType) =>
      listRelations({ source_type: "outline_node", relation_type: relationType, depth: 1 })
        .then((res) => res.relations)
        .catch(() => []),
    ),
  );
  return buildNodeHookMarks(groups.flat());
}
