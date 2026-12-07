#!/usr/bin/env node
// @whispering233/ai-editor-server 入口（T6.1 服务骨架）
//
// 职责：
// - startServer(projectRoot, opts?)：检测/初始化项目→ 装配 Hono（错误中间件 +
// 来源校验 + /api/v1/health 探活）→ 端口策略监听（按形态分段，见 `PORT_RANGES`）→
// 可选打开浏览器（127.0.0.1，禁 localhost）
// - SPA 静态托管：client/dist 静态文件 + 非 /api GET fallback 到 index.html（单进程架构）
// - 直接执行（node packages/server/dist/index.js [projectRoot]）时自动启动；业务路由（routes/）
// 留到切片 1 挂载（结构预留：health 旁并列注册即可）
// - bin 入口（打包安装）：package.json "bin": {"ai-editor": "dist/index.js"}——
// shebang 必须是文件首行（tsc 构建保留），npm 全局/本地安装后生成 ai-editor 命令；
// argv[2] 为项目根（缺省 cwd），NODE_ENV 非 development 即生产态（端口在 web 分段内自动 +1）
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { existsSync, realpathSync } from "node:fs";
import { dirname, extname, isAbsolute, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { Hono } from "hono";
import { logger } from "hono/logger";
import { createAdaptorServer, type ServerType } from "@hono/node-server";
import type { AddressInfo } from "node:net";
import { PORT_RANGES, API_BASE_PATH } from "@whispering233/ai-editor-shared";
import { errorHandler, fail, ok } from "./middleware/error.js";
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

/** 静态文件 MIME（client/dist 产物类型） */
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
 /** 监听端口（默认取形态分段起点：dev → `PORT_RANGES.dev`，否则 `PORT_RANGES.web`；0 = 系统分配，测试用） */
  port?: number;
 /** 端口被占时的 +1 重试次数（默认取形态分段的 `attempts`；1 = 严格单端口，被占直接报错） */
  maxAttempts?: number;
 /**
 * dev 态：端口被占直接报错（dev 分段为严格单端口：Vite proxy 固定指向其起点，自动 +1 会造成
 * proxy 与实际监听不一致）；默认取 NODE_ENV === "development"
 */
  dev?: boolean;
 /** 启动后打开浏览器（默认非 dev 态开启；测试传 false） */
  openBrowser?: boolean;
 /** client/dist 目录覆盖（默认从 server 包相对位置推导；测试用临时 fixture） */
  clientDist?: string;
}

export interface ServerHandle {
  app: Hono;
  server: ServerType;
 /** 实际监听端口（port=0 时为系统分配值） */
  port: number;
 /** 启动时检测到的项目（目录含 project.json）；null = 待命（前端引导 create/open） */
  project: ProjectContext | null;
 /** 关闭服务并释放数据库连接 */
  close: () => Promise<void>;
}

/**
 * 探测 client/dist 位置（双路径解析，纯函数——baseDir 为当前模块所在目录）：
 * 1. **monorepo 开发态**：packages/server/{dist,src} → ../../client/dist（Vite 构建产物原位）
 * 2. **打包安装态**（fallback）：node_modules/@whispering233/ai-editor-server/dist → ../client-dist
 * （prepack 时由 scripts/copy-client-dist.mjs 复制到包根，随 tarball 携带）
 * 探测优先：monorepo 路径存在即用（开发态 client/dist 已构建时走 1）；都不存在返回 2 的路径，
 * SPA fallback 优雅降级（404 JSON 提示「client/dist 未构建」，不崩溃）。
 * 导出供单测以 fixture 目录覆盖三种探测情形（defaultClientDist 保持私有调用）。
 */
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

/**
 * 按创作根偏好恢复上次打开的项目（lastProject）：
 * - 无记录 / 目录已不存在（readProjectFile → null）→ null（待命）
 * - project.json 损坏或打开失败（readProjectFile/openDatabase 抛错）→ null（**不阻断启动**：
 * 宁回书架也不让一次坏数据把服务起不起来）
 */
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

/** 安全读取文件：不存在/目录/越权返回 null */
async function readFileSafe(filePath: string): Promise<Buffer | null> {
  try {
    return await readFile(filePath);
  } catch {
    return null;
  }
}

/**
 * 启动服务：
 * 1. 检测项目（detectProject）：目录含 project.json → 打开并设为当前项目（部署场景「启动即用」）；
 * 无 project.json → 待命（不初始化、不建文件——前端 Dashboard 引导 create/open，S1.4）
 * 2. 装配 Hono：errorHandler → originCheck → 路由（health + project + settings + SPA）
 * 3. 监听端口：dev 被占直接报错；生产被占自动 +1 重试
 * 4. 非 dev 且 openBrowser 默认开启时，打开 http://127.0.0.1:{实际端口}
 */
export async function startServer(projectRoot: string, options: StartServerOptions = {}): Promise<ServerHandle> {
  const dev = options.dev ?? process.env.NODE_ENV === "development";
  const range = dev ? PORT_RANGES.dev : PORT_RANGES.web;
  const port = options.port ?? range.base;
  const attempts = options.maxAttempts ?? range.attempts;
  const openBrowser = options.openBrowser ?? !dev;
  const clientDist = options.clientDist ?? defaultClientDist();

 // 创作根归一化（2026-08 修复）：CLI 以相对路径启动（node packages/server/dist/index.js
 // test-project）时，原值直接注入会导致 GET /api/v1/project/list 返回相对 rootPath，
 // 前端 buildWorkspacePath(rootPath, kind, name) 拼出相对路径后，POST /project/create 的
 // resolveProjectDir 中 isAbsolute 校验失败 → 400 INVALID_PROJECT_PATH。此处统一基于
 // process.cwd resolve 为绝对路径（对绝对输入幂等），detectProject/setProjectRoot
 // 及其下游消费方全部使用归一化值；create/open 请求体 path 仍要求绝对（安全校验不变）。
  const root = resolve(projectRoot);

 // pi 配置目录（本机级，docs/design/config.md §1）：必须在任何 pi 实例之前落地——
 // 下面的 getSettingsManager() 与路由里的 ModelRuntime 都从 PI_CODING_AGENT_DIR 派生路径。
 // 缺省 ~/.ai-editor/pi-agent，用户可在设置页改成任意目录（与 pi CLI 的 ~/.pi/agent 隔离）。
  initPiAgentDir();

 // 调试配置初始化（**启动读一次**：<创作根>/.ai-editor/config.json——唯一来源，细粒度
 // 四类别 chat/request/usage/http；文件不存在/非法 JSON/结构不符 → 全关；
 // 不阻断启动。运行中改配置文件不生效——热加载 YAGNI）
  initDebugConfig(root);

  // 云端存档状态初始化（卡 2）：创作根是 `cloud.json` 的定位依据（注入后 `cloud/state.ts` 才能
  // 读写配置；未注入 → 一律视为未配置——仅影响测试/降级路径，不阻断启动）
  initCloudState(root);

  // 出站 HTTP dispatcher（嵌入 pi 运行时的必需环节，见 http-dispatcher.ts 文件头）：
  // 装 undici dispatcher 以拿到 pi CLI 同款行为（IPv6 黑洞链路的 autoSelectFamily 退避 +
  // 环境代理支持 + 可配 HTTP 空闲超时）；不装 → 部分网络下 provider 请求稳定 ETIMEDOUT。
  const settings = getSettingsManager();
  applyHttpProxySettings(settings.getGlobalSettings().httpProxy);
  configureHttpDispatcher(settings.getHttpIdleTimeoutMs());

 // 检测语义（设计缺陷修复）：不再无条件初始化——待命态下 GET /project/config → 409
 // NO_PROJECT_OPEN，前端引导「新建/打开项目」（client store loadConfig 已处理该错误码）
// 上次书籍恢复（2026-09 用户需求「打开时直接进入上一次选择的书籍」）：创作根自身不是项目时，
// 按 <创作根>/.ai-editor/config.json 的 lastProject（上次 open 成功的目录）尝试打开——路径已
// 删除/移动（无 project.json）或 project.json 损坏（readProjectFile 抛错）都静默回待命（书架页）
  const project = detectProject(root) ?? detectLastProject(root);
  if (project !== null) {
    setCurrentProject(project); // 启动即打开（部署场景）；null 则保持待命
 // S4.2 启动一致性校验：以大纲节点软删为准补标 DB 关联记录
 //（先 DB 后 JSON 崩溃窗口的幽灵形态兜底，幂等；无软删节点不输出日志）
    logSoftDeleteReconcile(reconcileSoftDelete(project));
  }

 // 书架模式（S1.5）：root = 创作根，GET /api/v1/project/list 扫描 books/ 子目录
 // 需要创作根路径（与 currentProject 无关——待命态也要能列书）；兼容旧语义：
 // 创作根自身有 project.json 仍按 detectProject 打开，list 只列 books/（根自身不是书）
  setProjectRoot(root);

  const app = new Hono();

 // 中间件装配顺序：错误兜底 →（调试）请求日志 → 来源校验
  app.onError(errorHandler());
 // 请求日志（hono 内置中间件，零新依赖）：**仅 http 类别开启时挂载**——测试与日常
 // 启动默认输出干净（hono logger 逐请求打印会刷屏）；调试配置 categories 含 "http"（或
 // env 回退全开）时每个请求打一行（方法 路径 状态码 耗时，hono logger 内置格式，
 // console.log stdout）
  if (isCategoryEnabled("http")) {
    app.use("*", logger());
  }
  app.use("*", originCheckMiddleware());

 // 探活路由（本卡基础路由；切片 1 起在下方并列挂载 routes/ 业务路由）
  app.get(`${API_BASE_PATH}/health`, (c) => c.json(ok({ status: "ok" })));

 // 路由挂载：组清单 / 顺序 / kind 守卫全在 mounts.ts（唯一来源，kind-guard.test.ts 也从这里派生）
  const guarded = new Set<string>();
  for (const mount of ROUTE_MOUNTS) {
    if (mount.kind !== undefined && !guarded.has(mount.path)) {
      // 守卫必须先于同前缀的 app.route 注册（Hono 按注册序组合中间件与 handler）
      app.use(`${API_BASE_PATH}${mount.path}/*`, requireKind(mount.kind));
      guarded.add(mount.path);
    }
    app.route(`${API_BASE_PATH}${mount.path}`, mount.routes);
  }

 // 兜底：/api/* → JSON 404；其他 GET/HEAD → 静态文件 → SPA fallback index.html
  app.notFound(async (c) => {
    const path = c.req.path;
    if (path.startsWith("/api/")) {
      return c.json(fail("NOT_FOUND", `未知 API 端点: ${path}`), 404);
    }
    if (c.req.method !== "GET" && c.req.method !== "HEAD") {
      return c.json(fail("NOT_FOUND", `未知端点: ${path}`), 404);
    }
 // 静态文件（含 client 的 public/ 拷贝）：路径必须解析在 clientDist 内（防目录穿越）
    const clientRoot = resolve(clientDist);
    const candidate = resolve(clientRoot, `.${path}`);
    if (candidate.startsWith(clientRoot + sep)) {
      const data = await readFileSafe(candidate);
      if (data) {
        return new Response(data, { headers: { "Content-Type": contentTypeFor(candidate) } });
      }
    }
 // SPA fallback（/* → index.html；client/dist 未构建时优雅降级提示）
    const html = await readFileSafe(join(clientRoot, "index.html"));
    if (!html) {
      return c.json(
        fail("NOT_FOUND", "client/dist 未构建（请先运行 pnpm --filter @whispering233/ai-editor-client build）"),
        404,
      );
    }
    return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } });
  });

 // 端口策略：在形态分段内 +1 重试（`attempts` = 1 即严格单端口，被占直接报错）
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
 // 生产态：+1 重试
    }
  }
  if (server === null) throw new Error("端口监听失败（不可达）");

  if (openBrowser) {
    await openBrowserUrl(`http://127.0.0.1:${actualPort}`); // 127.0.0.1 而非 localhost
  }

  return {
    app,
    server,
    port: actualPort,
    project,
    close: async () => {
      stopAutoBackup(); // B2.2：服务关闭停止自动备份调度（无残留句柄）
      await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
      if (project !== null) {
        closeProject(project); // 待命态（project=null）无连接可释放
      }
    },
  };
}

/** 基于 @hono/node-server 的监听：'listening' 成功 / 'error'（如 EADDRINUSE）失败 */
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

/** 打开浏览器（xdg-open/open/start，失败静默——无图形环境不阻塞） */
export async function openBrowserUrl(url: string): Promise<void> {
  const platform = process.platform;
  const cmd = platform === "win32" ? "cmd" : platform === "darwin" ? "open" : "xdg-open";
  const args = platform === "win32" ? ["/c", "start", "", url] : [url];
  try {
    await new Promise<void>((resolveOpen, reject) => {
      execFile(cmd, args, (err) => (err ? reject(err) : resolveOpen()));
    });
  } catch {
 // 打开失败静默（无图形环境等）
  }
}

// ============ 直接执行入口（bin/生产态：ai-editor [projectRoot]） ============

/**
 * 解析 AI_EDITOR_PORT 环境变量（bin 入口用，防御非法输入）：
 * 合法范围 = 1-65535 的整数端口；未设置/空串/NaN/越界/非整数 → undefined，
 * 调用方回退当前形态的分段起点（`PORT_RANGES`）。此前 `Number("abc")` → NaN 会传入
 * 端口逻辑导致监听行为未定义；回退默认是文档声明端口，启动日志会打印实际端口，
 * 无歧义且不中断启动（与生产态端口容错精神一致，不升级为启动失败）。
 */
export function parsePortEnv(value: string | undefined): number | undefined {
  if (value === undefined || value === "") return undefined;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 65535) return undefined;
  return n;
}

/** 直接执行入口的创作根候选（纯函数，便于真值表测试） */
export interface ProjectRootInput {
  /** argv 第 2 参（可相对；startServer 内部再 resolve） */
  argvRoot: string | undefined;
  /** AI_EDITOR_PROJECT_ROOT（仅开发态读取） */
  envRoot: string | undefined;
  cwd: string;
  /** NODE_ENV === "development" */
  dev: boolean;
}

/**
 * 解析直接执行入口的创作根：**argv > env（仅开发态）> cwd**。
 * env 必须是绝对路径（相对路径按 `packages/server` 的 cwd 解析会静默指错书库）；
 * 空串 / 纯空白按未设置处理。生产 / 桌面形态不读 env（`dev=false`），避免环境变量改变真实书库。
 */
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

//
// isDirectRun 判定（打包安装实测修复）：npm 安装 bin 后 node_modules/.bin/ai-editor 是指向
// dist/index.js 的**符号链接**——经 bin 执行时 process.argv[1] 是 symlink 路径而非真实文件路径，
// 直接与 import.meta.url 比较会误判为「非直接执行」导致进程静默退出（无输出、exit 0）。
// 因此两侧都经 realpathSync 归一化后再比较。
//
// 桌面版（Electron 主进程 import 本模块，2026-09 实测）：Electron 的 process.argv[1] 是**命令行开关**
// （如 `--no-sandbox`）而非脚本路径 → 未做防护的 realpathSync 抛 ENOENT 打挂整个主进程。
// 故判定包一层 try/catch：路径不存在/不可解析一律判否（bin 语义不变，只是不再抛错）。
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
 // AI_EDITOR_PORT 环境变量可覆盖默认端口（端口策略；测试/多实例场景用，
 // 如打包安装冒烟与 dev server 并存时指定独立端口）——覆盖即绕过分段隔离；
 // 非法值（NaN/越界）回退当前形态的分段起点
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
