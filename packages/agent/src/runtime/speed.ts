import type { AgentSessionEvent } from "@earendil-works/pi-coding-agent";
import type { ChatSpeed } from "@whispering233/ai-editor-shared";

export const SPEED_MIN_DURATION_MS = 250;

const DELTA_EVENT_TYPES: ReadonlySet<string> = new Set<string>(["text_delta", "thinking_delta", "toolcall_delta"]);

export interface SpeedMeterOptions {
  now?: () => number;
}

export interface SpeedMeter {
  onEvent(event: AgentSessionEvent): ChatSpeed | null;
}

export function createSpeedMeter({ now = () => performance.now() }: SpeedMeterOptions = {}): SpeedMeter {
  let startedAt: number | null = null;

  return {
    onEvent(event) {
      if (
        event.type === "message_update" &&
        event.message.role === "assistant" &&
        DELTA_EVENT_TYPES.has(event.assistantMessageEvent.type)
      ) {
        startedAt ??= now();
        return null;
      }
      if (event.type !== "message_end" || event.message.role !== "assistant") return null;

      const started = startedAt;
      startedAt = null;
      if (started === null) return null;

      const { output } = event.message.usage;
      if (output <= 0) return null;
      const { stopReason } = event.message;
      if (stopReason === "error" || stopReason === "aborted") return null;

      const ms = now() - started;
      if (ms < SPEED_MIN_DURATION_MS) return null;
      return { outputTokens: output, ms, tps: output / (ms / 1000) };
    },
  };
}
