// 测试装配基座：手搭 Hono app（只挂被测路由组）
//
// 与 `bootTestServer` 分工：这一支**故意不装配 index.ts**，用于「只测一个路由组」的用例；
// 走真实 app 的用例（守卫挂载点、SPA 兜底、启动流程）必须用 `bootTestServer`。
// 两者都带 errorHandler 与来源校验——少了它们，403/400 的文案与状态码就不是生产口径。

import { Hono } from "hono";
import { errorHandler } from "../middleware/error.js";
import { originCheckMiddleware } from "../origin-check.js";

export interface TestMount {
  /** 挂载路径（与 `app.route()` 的第一参一致，如 `/api/v1/annotation`） */
  path: string;
  routes: Hono;
}

/** 建一个只挂被测路由组的 app（errorHandler + 来源校验已就位） */
export function createTestApp(mounts: TestMount | TestMount[]): Hono {
  const app = new Hono();
  app.onError(errorHandler());
  app.use("*", originCheckMiddleware());
  for (const mount of Array.isArray(mounts) ? mounts : [mounts]) {
    app.route(mount.path, mount.routes);
  }
  return app;
}
