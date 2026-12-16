import { normalizeSourceUrl, REFERENCE_EXCERPT_PREVIEW_CHARS, truncate } from "@whispering233/ai-editor-shared";
import { listEntities } from "@whispering233/ai-editor-db";
import type { ProposeCreateReferenceArgs } from "../schemas/index.js";
import type { ToolContext } from "../context.js";
import { buildProposal, proposalRun } from "./types.js";

function firstLineOf(text: string): string {
  return text.split(/\r?\n/)[0];
}

function nonEmptyUrl(value: string | null | undefined): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value : undefined;
}

function existingReferenceName(ctx: ToolContext, url: string | undefined): string | undefined {
  if (url === undefined || normalizeSourceUrl(url) === "") return undefined;
  return listEntities(ctx.db, { type: "reference", filters: { url }, limit: 1 }).items[0]?.name;
}

function referenceData(args: ProposeCreateReferenceArgs, content?: string): Record<string, unknown> {
  const data: Record<string, unknown> = {};
  if (args.type !== undefined) data.type = args.type;
  if (content !== undefined) data.content = content;
  const url = nonEmptyUrl(args.url);
  if (url !== undefined) data.url = url;
  if (args.tags !== undefined) data.tags = args.tags;
  return data;
}

function previewOf(args: ProposeCreateReferenceArgs): Record<string, unknown> {
  const content = args.content === undefined ? undefined : truncate(firstLineOf(args.content), REFERENCE_EXCERPT_PREVIEW_CHARS);
  return { type: "propose_create_reference", args: { name: args.name, data: referenceData(args, content) } };
}

export function buildProposeCreateReference(ctx: ToolContext, args: ProposeCreateReferenceArgs): ReturnType<typeof buildProposal> {
  const existingName = existingReferenceName(ctx, nonEmptyUrl(args.url));
  const sourceHint = existingName === undefined ? "" : `（该来源已存在《${existingName}》）`;
  return buildProposal(
    ctx,
    "propose_create_reference",
    { name: args.name, data: referenceData(args, args.content) },
    [],
    `创建参考资料「${args.name}」${args.type !== undefined ? `（${args.type}）` : ""}${sourceHint}`,
    previewOf(args),
  );
}

export const runProposeCreateReference = proposalRun(buildProposeCreateReference);
