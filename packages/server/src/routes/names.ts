import { Hono } from "hono";
import { getEntity, findOutlineNode, readOutlineFile } from "@whispering233/ai-editor-db";
import { isVisibleNode, ENTITY_ID_PREFIX, ENTITY_TYPE_LABELS, OUTLINE_NODE_ID_PREFIX, OUTLINE_NODE_TYPE_LABELS } from "@whispering233/ai-editor-shared";
import { namesResolveReqSchema } from "@whispering233/ai-editor-shared/schemas";
import type { OutlineFileNode } from "@whispering233/ai-editor-shared";
import { namesResolveResSchema } from "@whispering233/ai-editor-shared/schemas";
import { parseJsonBody } from "../json-body.js";
import { okParsed } from "../middleware/error.js";
import { requireCurrentProject, type ProjectContext } from "../project-context.js";

export const namesRoutes = new Hono();

const ENTITY_PREFIXES: string[] = Object.values(ENTITY_ID_PREFIX);

const OUTLINE_PREFIXES: string[] = Object.values(OUTLINE_NODE_ID_PREFIX);

function resolveOne(id: string, project: ProjectContext): { label: string; name: string } | null {
  for (const prefix of ENTITY_PREFIXES) {
    if (id.startsWith(prefix)) {
      const row = getEntity(project.db, id);
      return row === null ? null : { label: ENTITY_TYPE_LABELS[row.type], name: row.name };
    }
  }
  for (const prefix of OUTLINE_PREFIXES) {
    if (id.startsWith(prefix)) {
      const tree = readOutlineFile(project.root);
      const node = findOutlineNode(tree, id) as OutlineFileNode | undefined;
      if (!isVisibleNode(node)) return null;
      return { label: OUTLINE_NODE_TYPE_LABELS[node.type], name: node.title };
    }
  }
  return null;
}

namesRoutes.post("/resolve", async (c) => {
  const project = requireCurrentProject();
  const data = await parseJsonBody(c, namesResolveReqSchema);
  const uniqueIds = [...new Set(data.ids)];
  const names: Record<string, { label: string; name: string } | null> = {};
  for (const id of uniqueIds) {
    names[id] = resolveOne(id, project);
  }
  return okParsed(c, namesResolveResSchema, { names }, "names resolve");
});
