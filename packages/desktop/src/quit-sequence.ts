export function shouldCloseServerOnBeforeQuit(windowCount: number): boolean {
  return windowCount === 0;
}

export function shouldSkipFlushOnClose({ flushed, serverClosing }: {
  flushed: boolean;
  serverClosing: boolean;
}): boolean {
  return flushed || serverClosing;
}