import { writeProjectFile } from "@whispering233/ai-editor-db";

const DEFAULT_TIME = "2026-08-01T10:00:00Z";

export function seedProjectConfig(
  dir: string,
  options: { currentPosition?: string | null; deductionNodes?: string[]; time?: string; name?: string } = {},
): void {
  writeProjectFile(dir, {
    id: "proj-test",
    name: options.name ?? "测试书",
    language: "zh",
    schema_version: 1,
    current_position: options.currentPosition ?? null,
    created_at: options.time ?? DEFAULT_TIME,
    updated_at: options.time ?? DEFAULT_TIME,
    ...(options.deductionNodes === undefined ? {} : { deduction_nodes: options.deductionNodes }),
  });
}
