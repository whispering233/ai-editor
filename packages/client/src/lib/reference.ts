import type { DocumentImportPlan } from "./document-io";
import { planDocumentImport } from "./document-io";
import { parseReferenceFrontmatter } from "./reference-frontmatter";
import { parseTagsInput, tagsToInput } from "./timeline";
import { DEFAULT_REFERENCE_TYPE } from "@whispering233/ai-editor-shared";

export const TYPE_LABELS: Record<string, string> = {
  material: "素材摘抄",
  inspiration: "灵感记录",
  theory: "写作理论",
  reference: "设定参考",
};

export function referenceTypeLabel(type: string): string {
  return TYPE_LABELS[type] ?? type;
}

export function referenceSource(data: Record<string, unknown> | undefined): string {
  const url = data?.url;
  return typeof url === "string" ? url : "";
}

export function referenceSaveData(
  form: { type: string; tagsInput: string; url: string },
  content: string,
): Record<string, unknown> {
  const tags = parseTagsInput(form.tagsInput);
  const url = form.url.trim();
  return {
    type: form.type,
    ...(url === "" ? {} : { url }),
    ...(tags.length === 0 ? {} : { tags }),
    ...(content === "" ? {} : { content }),
  };
}

export interface ReferenceMetadataBaseline {
  name: string;
  data: Record<string, unknown> | undefined | null;
}

export interface ReferenceMetadataForm {
  name: string;
  type: string;
  tagsInput: string;
  url: string;
}

export function referenceMetadataDirty(
  detail: ReferenceMetadataBaseline,
  form: ReferenceMetadataForm,
): boolean {
  const data = detail.data ?? {};
  const originalType = typeof data.type === "string" ? data.type : DEFAULT_REFERENCE_TYPE;
  const originalUrl = typeof data.url === "string" ? data.url.trim() : "";
  const originalTags = parseTagsInput(tagsToInput(data.tags));
  const formTags = parseTagsInput(form.tagsInput);
  return (
    form.name.trim() !== detail.name ||
    form.type !== originalType ||
    form.url.trim() !== originalUrl ||
    formTags.length !== originalTags.length ||
    formTags.some((tag, i) => tag !== originalTags[i])
  );
}

export type ReferenceImportPlan =
  | { action: "apply"; name: string; content: string }
  | { action: "confirm-lossy"; name: string; content: string; unsupportedCount: number }
  | { action: "error"; message: string };

export function planReferenceImport(
  fileName: string,
  text: string,
  parseMarkdown: (markdown: string) => { content: string; roundTripped: string },
): ReferenceImportPlan {
  const { name, body } = parseReferenceFrontmatter(fileName, text);
  const plan: DocumentImportPlan = planDocumentImport(fileName, body, parseMarkdown);
  return plan.action === "error" ? plan : { ...plan, name };
}
