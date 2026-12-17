import { describe, expect, it } from "vitest";
import { addWritingChars } from "@whispering233/ai-editor-db";
import { getCurrentProject } from "../project-context.js";
import { api, createTestApp, createTestBook, projectCycle } from "../test-support/index.js";
import { localDateKey } from "../local-date.js";
import { writingStatsRoutes } from "./misc.js";

const T1 = "2026-11-01T10:00:00Z";

const cycle = projectCycle();
const app = createTestApp({ path: "/api/v1/writing-stats", routes: writingStatsRoutes });

describe("GET /api/v1/writing-stats", () => {
  it("空库：today 报本地日、totalChars 0、totalDays 0、days []", async () => {
    cycle.open(createTestBook());

    const res = await api(app).get("/api/v1/writing-stats");
    expect(res.status).toBe(200);
    const body = (res).data;
    expect(body).toEqual({ today: localDateKey(), totalChars: 0, totalDays: 0, days: [] });
    expect(body.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("两日累计：合计 / 天数 / 行集（升序、只有正增量日）", async () => {
    cycle.open(createTestBook());
    const db = getCurrentProject()!.db;
    addWritingChars(db, "2026-11-02", 80, T1);
    addWritingChars(db, "2026-10-31", 120, T1);

    const res = await api(app).get("/api/v1/writing-stats");
    expect(res.status).toBe(200);
    expect((res).data).toEqual({
      today: localDateKey(),
      totalChars: 200,
      totalDays: 2,
      days: [
        { date: "2026-10-31", chars: 120 },
        { date: "2026-11-02", chars: 80 },
      ],
    });
  });

  it("无当前项目 → 409 NO_PROJECT_OPEN", async () => {
    const res = await api(app).get("/api/v1/writing-stats");
    expect(res.status).toBe(409);
    expect((res).error.code).toBe("NO_PROJECT_OPEN");
  });
});