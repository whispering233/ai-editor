#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { existsSync, realpathSync } from "node:fs";
import { dirname, extname, isAbsolute, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { Hono } from "hono";
import { logger } from "hono/logger";
import { createAdaptorServer, type ServerType } from "@hono/node-server";
import type { AddressInfo } from "node:net";
import { PORT_RANGES, API_BASE_PATH } from "@whispering233/ai-editor-shared";
import { healthResSchema } from "@whispering233/ai-editor-shared/schemas";
import { errorHandler, fail, okParsed } from "./middleware/error.js";
import { stopAutoBackup } from "./backup.js";
import { initDebugConfig, isCategoryEnabled } from "./debug.js";
import { applyHttpProxySettings, configureHttpDispatcher } from "./http-dispatcher.js";
import { requireKind } from "./middleware/kind.js";
import { getSettingsManager } from "./model-runtime.js";
import { initPiAgentDir } from "./pi-agent-dir.js";
import {
  closeProject,
  detectProject,
  setCurrentProject,
  type ProjectContext,
} from "./project-context.js";
import { originCheckMiddleware } from "./origin-check.js";
import { setProjectRoot } from "./workspace.js";
import { ROUTE_MOUNTS } from "./mounts.js";
import { readLastProject } from "./last-project.js";
import { initCloudState } from "./cloud/state.js";
import { logSoftDeleteReconcile, reconcileSoftDelete } from "./consistency.js";

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".map": "application/json",
};

export interface StartServerOptions {
  port?: number;
  maxAttempts?: number;
  dev?: boolean;
  clientDist?: string;
}

export interface ServerHandle {
  app: Hono;
  server: ServerType;
  port: number;
  project: ProjectContext | null;
  close: () => Promise<void>;
}

export function resolveClientDist(baseDir: string): string {
  const monoDist = resolve(baseDir, "../../client/dist");
  if (existsSync(monoDist)) {
    return monoDist;
  }
  return resolve(baseDir, "../client-dist");
}

function defaultClientDist(): string {
  return resolveClientDist(dirname(fileURLToPath(import.meta.url)));
}

function detectLastProject(root: string): ProjectContext | null {
  const last = readLastProject(root);
  if (last === null) return null;
  try {
    return detectProject(last);
  } catch {
    return null;
  }
}

function contentTypeFor(file: string): string {
  return CONTENT_TYPES[extname(file).toLowerCase()] ?? "application/octet-stream";
}

async function readFileSafe(filePath: string): Promise<Buffer | null> {
  try {
    return await readFile(filePath);
  } catch {
    return null;
  }
}

export async function startServer(projectRoot: string, options: StartServerOptions = {}): Promise<ServerHandle> {
  const dev = options.dev ?? process.env.NODE_ENV === "development";
  const range = dev ? PORT_RANGES.dev : PORT_RANGES.web;
  const port = options.port ?? range.base;
  const attempts = options.maxAttempts ?? range.attempts;
  const clientDist = options.clientDist ?? defaultClientDist();

  const root = resolve(projectRoot);

  initPiAgentDir();

  initDebugConfig(root);

  initCloudState(root);

  const settings = getSettingsManager();
  applyHttpProxySettings(settings.getGlobalSettings().httpProxy);
  configureHttpDispatcher(settings.getHttpIdleTimeoutMs());

  const project = detectProject(root) ?? detectLastProject(root);
  if (project !== null) {
    setCurrentProject(project);
    logSoftDeleteReconcile(reconcileSoftDelete(project));
  }

  setProjectRoot(root);

  const app = new Hono();

  app.onError(errorHandler());
  if (isCategoryEnabled("http")) {
    app.use("*", logger());
  }
  app.use("*", originCheckMiddleware());

  app.get(`${API_BASE_PATH}/health`, (c) => okParsed(c, healthResSchema, { status: "ok" }, "health"));

  const guarded = new Set<string>();
  for (const mount of ROUTE_MOUNTS) {
    if (mount.kind !== undefined && !guarded.has(mount.path)) {
      app.use(`${API_BASE_PATH}${mount.path}/*`, requireKind(mount.kind));
      guarded.add(mount.path);
    }
    app.route(`${API_BASE_PATH}${mount.path}`, mount.routes);
  }

  app.notFound(async (c) => {
    const path = c.req.path;
    if (path.startsWith("/api/")) {
      return c.json(fail("NOT_FOUND", `未知 API 端点: ${path}`), 404);
    }
    if (c.req.method !== "GET" && c.req.method !== "HEAD") {
      return c.json(fail("NOT_FOUND", `未知端点: ${path}`), 404);
    }
    const clientRoot = resolve(clientDist);
    const candidate = resolve(clientRoot, `.${path}`);
    if (candidate.startsWith(clientRoot + sep)) {
      const data = await readFileSafe(candidate);
      if (data) {
        return new Response(data, { headers: { "Content-Type": contentTypeFor(candidate) } });
      }
    }
    const html = await readFileSafe(join(clientRoot, "index.html"));
    if (!html) {
      return c.json(
        fail("NOT_FOUND", "client/dist 未构建（请先运行 pnpm --filter @whispering233/ai-editor-client build）"),
        404,
      );
    }
    return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } });
  });

  const maxPort = port + attempts - 1;
  let server: ServerType | null = null;
  let actualPort = port;
  for (let p = port; p <= maxPort; p++) {
    try {
      server = await listenOnce(app.fetch, p);
      actualPort = p === 0 ? (server.address() as AddressInfo).port : p;
      break;
    } catch (err) {
      const eaddrinuse = (err as NodeJS.ErrnoException).code === "EADDRINUSE";
      if (!eaddrinuse || p === maxPort) {
        if (eaddrinuse) {
          throw new Error(
            `端口 ${port} 已被占用（${dev ? "dev 态不自动 +1，请指定其他端口" : `已尝试至 ${maxPort}`}）`,
          );
        }
        throw err;
      }
    }
  }
  if (server === null) throw new Error("端口监听失败（不可达）");

  return {
    app,
    server,
    port: actualPort,
    project,
    close: async () => {
      stopAutoBackup();
      await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
      if (project !== null) {
        closeProject(project);
      }
    },
  };
}

function listenOnce(fetchHandler: Parameters<typeof createAdaptorServer>[0]["fetch"], port: number): Promise<ServerType> {
  return new Promise((resolveListen, reject) => {
    const server = createAdaptorServer({ fetch: fetchHandler, hostname: "127.0.0.1", port });
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => {
      server.removeListener("error", reject);
      resolveListen(server);
    });
  });
}

export function parsePortEnv(value: string | undefined): number | undefined {
  if (value === undefined || value === "") return undefined;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 65535) return undefined;
  return n;
}

export interface ProjectRootInput {
  argvRoot: string | undefined;
  envRoot: string | undefined;
  cwd: string;
  dev: boolean;
}

export function resolveProjectRoot(input: ProjectRootInput): string {
  const argvRoot = input.argvRoot?.trim();
  if (argvRoot !== undefined && argvRoot !== "") return argvRoot;
  if (input.dev) {
    const envRoot = input.envRoot?.trim();
    if (envRoot !== undefined && envRoot !== "") {
      if (!isAbsolute(envRoot)) {
        throw new Error(`AI_EDITOR_PROJECT_ROOT 必须是绝对路径（收到: ${envRoot}）`);
      }
      return envRoot;
    }
  }
  return input.cwd;
}

function isDirectExecution(): boolean {
  const entry = process.argv[1];
  if (entry === undefined) return false;
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

const isDirectRun = isDirectExecution();

if (isDirectRun) {
  const dev = process.env.NODE_ENV === "development";
  const projectRoot = resolveProjectRoot({
    argvRoot: process.argv[2],
    envRoot: process.env.AI_EDITOR_PROJECT_ROOT,
    cwd: process.cwd(),
    dev,
  });
  const port = parsePortEnv(process.env.AI_EDITOR_PORT);
  const handle = await startServer(projectRoot, { dev, ...(port !== undefined ? { port } : {}) });
  console.log(
    handle.project === null
      ? `[ai-editor] 服务已启动: http://127.0.0.1:${handle.port}（未打开项目，等待创建或打开: ${projectRoot}）`
      : `[ai-editor] 服务已启动: http://127.0.0.1:${handle.port}（已打开项目: ${handle.project.root}）`,
  );

  const shutdown = () => {
    void handle.close().finally(() => process.exit(0));
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
