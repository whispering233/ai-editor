import { Hono } from "hono";
import { errorHandler } from "../middleware/error.js";
import { originCheckMiddleware } from "../origin-check.js";

export interface TestMount {
  path: string;
  routes: Hono;
}

export function createTestApp(mounts: TestMount | TestMount[]): Hono {
  const app = new Hono();
  app.onError(errorHandler());
  app.use("*", originCheckMiddleware());
  for (const mount of Array.isArray(mounts) ? mounts : [mounts]) {
    app.route(mount.path, mount.routes);
  }
  return app;
}
