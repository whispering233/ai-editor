import type { ErrorCode } from "@whispering233/ai-editor-shared";
import { CLIENT_NETWORK_ERROR } from "../lib/api";

export interface SSEMessage {
  event: string;
  data: string;
}

export const SSE_DONE = "[DONE]";

export const DEFAULT_SSE_TIMEOUT_MS = 60_000;

export interface SSEOptions {
  onEvent: (event: string, data: unknown) => void;
  timeoutMs?: number;
  onTimeout?: () => void;
  onEnd?: () => void;
  signal?: AbortSignal;
  body?: unknown;
}

export function parseSSEFrames(buffer: string): { frames: string[]; rest: string } {
  const frames: string[] = [];
  let rest = buffer;
  let idx: number;
  while ((idx = rest.indexOf("\n\n")) !== -1) {
    frames.push(rest.slice(0, idx));
    rest = rest.slice(idx + 2);
  }
  return { frames, rest };
}

export function parseSSEFrame(frame: string): SSEMessage | null {
  let event = "message";
  const dataLines: string[] = [];
  for (const line of frame.split("\n")) {
    if (line === "" || line.startsWith(":")) continue;
    if (line.startsWith("event:")) {
      event = line.slice("event:".length).trim();
    } else if (line.startsWith("data:")) {
      let value = line.slice("data:".length);
      if (value.startsWith(" ")) value = value.slice(1);
      dataLines.push(value);
    }
  }
  if (dataLines.length === 0) return null;
  return { event, data: dataLines.join("\n") };
}

function isErrorPayload(v: unknown): v is { error: { code: ErrorCode; message: string } } {
  if (typeof v !== "object" || v === null) return false;
  const e = (v as { error?: unknown }).error;
  return (
    typeof e === "object" &&
    e !== null &&
    typeof (e as { code?: unknown }).code === "string" &&
    typeof (e as { message?: unknown }).message === "string"
  );
}

export function fetchSSE(url: string, options: SSEOptions): () => void {
  const { onEvent, timeoutMs = DEFAULT_SSE_TIMEOUT_MS, onTimeout, onEnd, signal, body } = options;

  const controller = new AbortController();
  const onExternalAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener("abort", onExternalAbort);
  }

  let buffer = "";
  let done = false;
  let timedOut = false;
  let manualAbort = false;
  let failed = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const clearTimer = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const armTimer = () => {
    clearTimer();
    timer = setTimeout(() => {
      if (done) return;
      timedOut = true;
      done = true;
      onTimeout?.();
      controller.abort();
    }, timeoutMs);
  };

  const dispatch = (msg: SSEMessage): boolean => {
    if (msg.data === SSE_DONE) return false;
    let payload: unknown = msg.data;
    try {
      payload = JSON.parse(msg.data) as unknown;
    } catch {
    }
    onEvent(msg.event, payload);
    return msg.event !== "error";
  };

  armTimer();

  void (async () => {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
      });

      if (!res.ok || !res.body) {
        const json: unknown = await res.json().catch(() => null);
        const code = isErrorPayload(json) ? json.error.code : CLIENT_NETWORK_ERROR;
        const message = isErrorPayload(json)
          ? json.error.message
          : `SSE 请求失败（HTTP ${res.status}）`;
        done = true;
        failed = true;
        onEvent("error", { code, message });
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();

      while (!done) {
        const { done: streamDone, value } = await reader.read();
        if (streamDone) break;
        buffer = (buffer + decoder.decode(value, { stream: true })).replace(/\r\n/g, "\n");
        const { frames, rest } = parseSSEFrames(buffer);
        buffer = rest;
        for (const frame of frames) {
          const msg = parseSSEFrame(frame);
          if (!msg) continue;
          if (!dispatch(msg)) {
            done = true;
            break;
          }
          armTimer();
        }
      }

      if (!done && buffer.trim() !== "") {
        const msg = parseSSEFrame(buffer.trim());
        if (msg && !dispatch(msg)) done = true;
      }
    } catch {
      if (!timedOut && !manualAbort) {
        done = true;
        failed = true;
        onEvent("error", { code: CLIENT_NETWORK_ERROR, message: "网络请求失败" });
      }
    } finally {
      clearTimer();
      if (signal) signal.removeEventListener("abort", onExternalAbort);
      done = true;
      if (!timedOut && !manualAbort && !failed) onEnd?.();
    }
  })();

  return () => {
    if (done) return;
    manualAbort = true;
    done = true;
    clearTimer();
    controller.abort();
  };
}
