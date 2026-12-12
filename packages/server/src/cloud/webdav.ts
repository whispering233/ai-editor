import { HttpError } from "../middleware/error.js";

export const DEFAULT_WEBDAV_TIMEOUT_MS = 30_000;

const PROPFIND_BODY =
  '<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/><d:getcontentlength/><d:getlastmodified/></d:prop></d:propfind>';

const NS = "(?:[A-Za-z_][\\w.-]*:)?";
const RESPONSE_BLOCK_RE = new RegExp(`<${NS}response\\b[^>]*>([\\s\\S]*?)</${NS}response>`, "g");
const COLLECTION_RE = new RegExp(`<${NS}collection\\b`);

export interface DavEntry {
  href: string;
  name: string;
  path: string;
  isCollection: boolean;
  size: number | null;
  lastModified: string | null;
}

export interface WebdavClientOptions {
  url: string;
  username: string;
  password: string;
  timeoutMs?: number;
}

export interface WebdavClient {
  list(relPath: string): Promise<DavEntry[] | null>;
  mkcol(relPath: string): Promise<boolean>;
  ensureWorkingRoot(): Promise<boolean>;
  put(relPath: string, body: Uint8Array): Promise<void>;
  get(relPath: string): Promise<Uint8Array | null>;
  move(fromRelPath: string, toRelPath: string): Promise<void>;
  remove(relPath: string): Promise<void>;
  removeDir(relPath: string): Promise<void>;
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
}

function tagText(block: string, tag: string): string | null {
  const re = new RegExp(`<${NS}${tag}\\b[^>]*>([\\s\\S]*?)</${NS}${tag}>`);
  const m = re.exec(block);
  return m === null ? null : decodeXmlEntities((m[1] ?? "").trim());
}

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function hrefSegments(href: string): string[] {
  let path = href;
  if (/^https?:\/\//i.test(href)) {
    try {
      path = new URL(href).pathname;
    } catch {
    }
  }
  path = path.split(/[?#]/)[0] ?? path;
  return path
    .split("/")
    .filter((s) => s !== "")
    .map(decodeSegment);
}

function normalizeRel(relPath: string): string[] {
  return relPath.split("/").filter((s) => s !== "");
}

export function parsePropfind(xml: string): DavEntry[] {
  const out: DavEntry[] = [];
  for (const match of xml.matchAll(RESPONSE_BLOCK_RE)) {
    const block = match[1] ?? "";
    const href = tagText(block, "href");
    if (href === null || href === "") continue;
    const segments = hrefSegments(href);
    const sizeText = tagText(block, "getcontentlength");
    out.push({
      href,
      name: segments.length === 0 ? "" : (segments[segments.length - 1] as string),
      path: segments.join("/"),
      isCollection: COLLECTION_RE.test(block),
      size: sizeText !== null && /^\d+$/.test(sizeText) ? Number(sizeText) : null,
      lastModified: tagText(block, "getlastmodified"),
    });
  }
  return out.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

function isSelf(entryPath: string, relPath: string): boolean {
  const rel = normalizeRel(relPath).join("/");
  if (rel === "") return entryPath === "";
  return entryPath === rel || entryPath.endsWith(`/${rel}`);
}

export const CLOUD_WORK_DIR = "ai-editor";

export function createWebdavClient(options: WebdavClientOptions): WebdavClient {
  const baseWithoutWork = options.url.replace(/\/+$/, "");
  const base = `${baseWithoutWork}/${CLOUD_WORK_DIR}`;
  const timeoutMs = options.timeoutMs ?? DEFAULT_WEBDAV_TIMEOUT_MS;
  const authHeader = `Basic ${Buffer.from(`${options.username}:${options.password}`, "utf8").toString("base64")}`;

  const baseSegments: string[] = (() => {
    try {
      return normalizeRel(new URL(base).pathname).map(decodeSegment);
    } catch {
      return [];
    }
  })();

  function toBaseRelativeSegments(segments: string[]): string[] {
    if (baseSegments.length === 0) return segments;
    const head = segments.slice(0, baseSegments.length).join("/");
    return head === baseSegments.join("/") ? segments.slice(baseSegments.length) : segments;
  }

  function urlOf(relPath: string, withTrailingSlash = false): string {
    const encoded = normalizeRel(relPath).map(encodeURIComponent).join("/");
    if (encoded === "") return `${base}/`;
    return `${base}/${encoded}${withTrailingSlash ? "/" : ""}`;
  }

  async function davFetch(
    method: string,
    target: string,
    extra?: { body?: string | Uint8Array; headers?: Record<string, string> },
  ): Promise<Response> {
    try {
      return await fetch(target, {
        method,
        headers: { Authorization: authHeader, ...(extra?.headers ?? {}) },
        ...(extra?.body === undefined ? {} : { body: extra.body }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      const causeCode = describeErrorCause((err as { cause?: unknown }).cause);
      const detail =
        causeCode !== null && !reason.includes(causeCode) ? `${reason}（${causeCode}）` : reason;
      throw new HttpError(502, "CLOUD_UNREACHABLE", `无法连接云盘（${method}）：${detail}`);
    }
  }

  async function bodySnippet(res: Response): Promise<string> {
    try {
      const text = await res.text();
      return text.replace(/\s+/g, " ").trim().slice(0, 200);
    } catch {
      return "";
    }
  }

function describeErrorCause(cause: unknown): string | null {
  const direct = (cause as { code?: unknown } | null | undefined)?.code;
  if (typeof direct === "string" && direct !== "") return direct;
  const errors = (cause as { errors?: unknown } | null | undefined)?.errors;
  if (Array.isArray(errors)) {
    const codes = errors
      .map((e) => (e as { code?: unknown } | null | undefined)?.code)
      .filter((c): c is string => typeof c === "string" && c !== "");
    if (codes.length > 0) return [...new Set(codes)].join("/");
  }
  return null;
}

  async function throwMapped(res: Response, what: string): Promise<never> {
    const detail = await bodySnippet(res);
    const suffix = detail === "" ? "" : `：${detail}`;
    if (res.status === 507 || (res.status === 403 && /quota|insufficient|配额|空间|流量|容量/i.test(detail))) {
      throw new HttpError(502, "CLOUD_QUOTA_EXCEEDED", `云盘空间或上传流量不足（${what}）${suffix}`, res.status);
    }
    if (res.status === 401 || res.status === 403) {
      throw new HttpError(
        502,
        "CLOUD_AUTH_FAILED",
        `云盘认证失败（${what}，HTTP ${res.status}）——请检查 WebDAV 地址与用户名/应用密码`,
        res.status,
      );
    }
    throw new HttpError(502, "CLOUD_UNREACHABLE", `云盘返回 HTTP ${res.status}（${what}）${suffix}`, res.status);
  }

  return {
    async list(relPath) {
      const res = await davFetch("PROPFIND", urlOf(relPath, true), {
        headers: { Depth: "1", "Content-Type": "application/xml; charset=utf-8" },
        body: PROPFIND_BODY,
      });
      if (res.status === 404) return null;
      if (res.status !== 207 && !res.ok) await throwMapped(res, `列目录 ${urlOf(relPath, true)}`);
      const xml = await res.text();
      const parsed = parsePropfind(xml);
      if (parsed.length === 0) return null;
      return parsed
        .map((entry) => ({
          ...entry,
          path: toBaseRelativeSegments(entry.path === "" ? [] : entry.path.split("/")).join("/"),
        }))
        .filter((entry) => !isSelf(entry.path, relPath));
    },

    async ensureWorkingRoot() {
      const rootRes = await davFetch("MKCOL", baseWithoutWork);
      if (!rootRes.ok && rootRes.status !== 405 && rootRes.status !== 301 && rootRes.status !== 302) {
        await throwMapped(rootRes, `创建云盘根目录 ${baseWithoutWork}`);
      }
      const workRes = await davFetch("MKCOL", `${base}/`);
      if (workRes.ok) return true;
      if (workRes.status === 405 || workRes.status === 301 || workRes.status === 302) return false;
      await throwMapped(workRes, `创建工作目录 ${base}`);
      return false;
    },

    async mkcol(relPath) {
      const target = urlOf(relPath, false);
      const res = await davFetch("MKCOL", target);
      if (res.ok) return true;
      if (res.status === 405 || res.status === 301 || res.status === 302) return false;
      await throwMapped(res, `创建目录 ${target}`);
      return false;
    },

    async put(relPath, body) {
      const res = await davFetch("PUT", urlOf(relPath), {
        body,
        headers: { "Content-Type": "application/zip" },
      });
      if (!res.ok) await throwMapped(res, `上传 ${urlOf(relPath)}`);
    },

    async get(relPath) {
      const res = await davFetch("GET", urlOf(relPath));
      if (res.status === 404) return null;
      if (!res.ok) await throwMapped(res, `下载 ${urlOf(relPath)}`);
      return new Uint8Array(await res.arrayBuffer());
    },

    async move(fromRelPath, toRelPath) {
      const res = await davFetch("MOVE", urlOf(fromRelPath), {
        headers: { Destination: urlOf(toRelPath), Overwrite: "T" },
      });
      if (res.ok) return;
      if (res.status === 409 || res.status === 412) {
        await this.remove(toRelPath).catch(() => undefined);
        const retry = await davFetch("MOVE", urlOf(fromRelPath), {
          headers: { Destination: urlOf(toRelPath), Overwrite: "T" },
        });
        if (retry.ok) return;
        await throwMapped(retry, `改名 ${urlOf(fromRelPath)} → ${urlOf(toRelPath)}`);
      }
      await throwMapped(res, `改名 ${urlOf(fromRelPath)} → ${urlOf(toRelPath)}`);
    },

    async remove(relPath) {
      const res = await davFetch("DELETE", urlOf(relPath));
      if (res.status === 404) return;
      if (!res.ok) await throwMapped(res, `删除 ${urlOf(relPath)}`);
    },

    async removeDir(relPath) {
      const withSlash = urlOf(relPath, true);
      const first = await davFetch("DELETE", withSlash, { headers: { Depth: "infinity" } });
      if (first.ok || first.status === 404) return;
      const second = await davFetch("DELETE", urlOf(relPath));
      if (second.ok || second.status === 404) return;
      await throwMapped(second, `删除目录 ${urlOf(relPath)}`);
    },
  };
}
