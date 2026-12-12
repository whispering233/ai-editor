import { Hono } from "hono";
import { listWritingStats } from "@whispering233/ai-editor-db";
import type { WritingStatsRes } from "@whispering233/ai-editor-shared";
import { writingStatsResSchema } from "@whispering233/ai-editor-shared/schemas";
import { okParsed } from "../middleware/error.js";
import { requireCurrentProject } from "../project-context.js";
import { localDateKey } from "../local-date.js";

export const writingStatsRoutes = new Hono();

writingStatsRoutes.get("/", (c) => {
  const project = requireCurrentProject();
  const days = listWritingStats(project.db);
  const body: WritingStatsRes = {
    today: localDateKey(),
    totalChars: days.reduce((sum, day) => sum + day.chars, 0),
    totalDays: days.length,
    days,
  };
  return okParsed(c, writingStatsResSchema, body, "writing stats");
});