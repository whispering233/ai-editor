import { type DocumentImportPlan, markdownImportConfirmMessage, planDocumentImport, readTextFile } from "./document-io";
import { useUiStore } from "../stores/ui";

type MarkdownParser = (markdown: string) => { content: string; roundTripped: string };

export async function runImportFlow<P extends DocumentImportPlan>(
  file: File,
  options: {
    parseMarkdown: MarkdownParser;
    plan: (fileName: string, text: string, parseMarkdown: MarkdownParser) => P;
    confirmTail: string;
  },
): Promise<Exclude<P, { action: "error" }> | null> {
  let text: string;
  try {
    text = await readTextFile(file);
  } catch {
    useUiStore.getState().showToast("导入失败：文件读取异常", "error");
    return null;
  }
  const parsed = options.plan(file.name, text, options.parseMarkdown);
  const common: DocumentImportPlan = parsed;
  if (common.action === "error") {
    useUiStore.getState().showToast(common.message, "error");
    return null;
  }
  if (common.action === "confirm-lossy") {
    const ok = await useUiStore.getState().confirm({
      title: "导入 markdown（有损）",
      description: `${markdownImportConfirmMessage(common.unsupportedCount)}；${options.confirmTail}`,
    });
    if (!ok) return null;
  }
  return parsed as Exclude<P, { action: "error" }>;
}

export async function runDocumentImportFlow(
  file: File,
  editorApi: { parseMarkdown: (markdown: string) => { content: string; roundTripped: string } } | null,
  confirmTail: string,
  successText: string,
  onApply: (content: string) => void,
): Promise<void> {
  if (editorApi === null) return;
  const plan = await runImportFlow(file, {
    parseMarkdown: (markdown) => editorApi.parseMarkdown(markdown),
    plan: planDocumentImport,
    confirmTail,
  });
  if (plan === null) return;
  onApply(plan.content);
  useUiStore.getState().showToast(successText);
}
