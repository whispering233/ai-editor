import { createRelation } from "@whispering233/ai-editor-db";
import type { ToolContext } from "../context.js";

export interface RelationFixture {
  readonly db: ToolContext["db"];
  readonly dir: string;
}

export function relationLinks(fixture: RelationFixture) {
  const add = (sourceType: string, sourceId: string, targetType: string, targetId: string, relationType: string) =>
    createRelation(fixture.db, { sourceType, sourceId, targetType, targetId, relationType }, fixture.dir);
  return {
    appearsIn: (characterId: string, nodeId: string) => add("character", characterId, "outline_node", nodeId, "appears_in"),
    plotEdge: (source: string, target: string) => add("outline_node", source, "outline_node", target, "plot_edge"),
    ally: (source: string, target: string) => add("character", source, "character", target, "ally"),
    plant: (hookId: string, nodeId: string) => add("outline_node", nodeId, "hook", hookId, "plants"),
    advance: (hookId: string, nodeId: string) => add("outline_node", nodeId, "hook", hookId, "advances"),
    resolve: (hookId: string, nodeId: string) => add("outline_node", nodeId, "hook", hookId, "resolves"),
    depend: (hookA: string, hookB: string) => add("hook", hookA, "hook", hookB, "depends_on"),
  };
}
