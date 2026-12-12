import { appendFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";

const MAX_VALUE_CHARS = 2000;

export function logFilePath(userDataDir: string): string {
  return join(userDataDir, "logs", "ai-editor.log");
}

function formatValue(value: unknown): string {
  let text: string;
  if (value instanceof Error) {
    text = value.stack ?? `${value.name}: ${value.message}`;
  } else if (typeof value === "object" && value !== null) {
    try {
      text = JSON.stringify(value);
    } catch {
      text = String(value);
    }
  } else {
    text = String(value);
  }
  return text.length > MAX_VALUE_CHARS ? `${text.slice(0, MAX_VALUE_CHARS)}…[truncated]` : text;
}

export function formatLogArgs(args: unknown[]): string {
  return args.map(formatValue).join(" ");
}

export function formatLogLine(level: string, args: unknown[], at: Date = new Date()): string {
  return `${at.toISOString()} [${level}] ${formatLogArgs(args)}\n`;
}

export function redirectConsoleToFile(file: string): void {
  mkdirSync(dirname(file), { recursive: true });

  const levels: Array<["log" | "warn" | "error", string]> = [
    ["log", "info"],
    ["warn", "warn"],
    ["error", "error"],
  ];
  for (const [method, level] of levels) {
    const original = console[method].bind(console);
    console[method] = (...args: unknown[]) => {
      original(...args);
      try {
        appendFileSync(file, formatLogLine(level, args));
      } catch {
      }
    };
  }
}
