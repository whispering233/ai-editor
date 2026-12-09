// 码字统计路由测试（GET /api/v1/writing-stats，stats-1）
// 覆盖：空库（0 / 0 / []、today 格式）、两日累计与升序、无项目 409。
// 练习工作区 400 KIND_MISMATCH 的整组守卫在 kind-guard.test.ts（真实 startServer 装配）。
import { describe, expect, it } from "vitest";
import { addWritingChars } from "@whispering233/ai-editor-db";
import { getCurrentProject } from "../project-context.js";
import { createTestApp, createTestBook, HOST_HEADERS, projectCycle } from "../test-support/index.js";
import { localDateKey } from "../local-date.js";
import { writingStatsRoutes } from "./writing-stats.js";

const T1 = "2026-11-01T10:00:00Z";

const cycle = projectCycle();
const app = createTestApp({ path: "/api/v1/writing-stats", routes: writingStatsRoutes });

function openProject(): void {
  cycle.open(createTestBook());
}

describe("GET /api/v1/writing-stats", () => {
  it("空库：today 报本地日、totalChars 0、totalDays 0、days []", async () => {
    openProject();

    const res = await app.request("/api/v1/writing-stats", { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    const body = (await res.json()).data;
    expect(body).toEqual({ today: localDateKey(), totalChars: 0, totalDays: 0, days: [] });
    expect(body.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("两日累计：合计 / 天数 / 行集（升序、只有正增量日）", async () => {
    openProject();
    const db = getCurrentProject()!.db;
    addWritingChars(db, "2026-11-02", 80, T1);
    addWritingChars(db, "2026-10-31", 120, T1);

    const res = await app.request("/api/v1/writing-stats", { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({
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
    const res = await app.request("/api/v1/writing-stats", { headers: HOST_HEADERS });
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("NO_PROJECT_OPEN");
  });
});