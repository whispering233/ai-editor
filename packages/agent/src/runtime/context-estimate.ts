import { estimateContextTokens } from "@earendil-works/pi-ai/utils/estimate";
import { buildSessionProjection, convertToLlm, type SessionEntry } from "@earendil-works/pi-coding-agent";

export function estimateSessionContextTokens(
  entries: readonly SessionEntry[],
  leafId?: string | null,
): number | null {
  const projection = buildSessionProjection([...entries], leafId ?? undefined);
  const { tokens } = estimateContextTokens(convertToLlm(projection.messages));
  return tokens > 0 ? tokens : null;
}
