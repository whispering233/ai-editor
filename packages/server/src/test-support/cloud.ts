// 测试装配基座：内存版最小 WebDAV 服务端（stub 全局 fetch）
//
// 云端用例要「精确控制云盘目录内容 + 记录每个动词」——残留 `.tmp-` 名、别人手放的文件、
// 指定路径 DELETE/MOVE 返回 403 这些组合，用真 HTTP 服务造不出来。所以给一个内存 DAV 替身，
// 协议细节（MKCOL 父目录缺失 409、`Overwrite: F` 412、DELETE/MOVE 404）按 WebDAV 语义给。
// 变体靠**数据**表达、不加开关：失败注入直接改返回对象上的 `deleteFailure` / `moveFailure`
// （缺省 null = 不注入），因此「零注入」的用例行为与没有这两个字段时一致。
//
// `getlastmodified` 取节点自己的 mtime；`cloud/webdav.ts` 只把它原样解析成字符串、同步逻辑
// 不消费（集合与时间戳都以文件名为准）⇒ 该时间不参与任何判定。

import { vi } from "vitest";

export interface FakeDavNode {
  isDir: boolean;
  bytes: Uint8Array;
  mtime: number;
}

export interface FakeDavCall {
  method: string;
  /** 相对云盘根的路径（"" = 根） */
  path: string;
  /** MOVE 的目标路径（其它动词没有） */
  destination?: string;
}

export interface FakeDav {
  /** 云盘状态：相对云盘根的路径（"" = 根）→ 节点 */
  store: Map<string, FakeDavNode>;
  /** 按发生顺序记录的请求（断言「一次推送」与「零网络请求」） */
  calls: FakeDavCall[];
  /** 命中路径的 DELETE 返回 403（缺省不注入） */
  deleteFailure: ((rel: string) => boolean) | null;
  /** 命中 (rel, destination) 的 MOVE 返回 403（缺省不注入） */
  moveFailure: ((rel: string, destination: string) => boolean) | null;
}

/** 绝对 URL → 相对云盘根的路径（请求路径 = base + `/ai-editor` + relPath） */
function relOfUrl(base: string, input: string): string {
  const pathname = new URL(input).pathname;
  const basePath = `${new URL(base).pathname.replace(/\/+$/, "")}/ai-editor`;
  const rest = pathname.startsWith(basePath) ? pathname.slice(basePath.length) : pathname;
  return rest
    .split("/")
    .filter((s) => s !== "")
    .map((s) => decodeURIComponent(s))
    .join("/");
}

/** 相对路径 → PROPFIND 里的 href（逐段百分号编码；目录带尾斜杠） */
function hrefOf(base: string, rel: string, isDir: boolean): string {
  const basePath = new URL(base).pathname.replace(/\/+$/, "");
  const encoded = rel
    .split("/")
    .filter((s) => s !== "")
    .map(encodeURIComponent)
    .join("/");
  return encoded === "" ? `${basePath}/` : `${basePath}/${encoded}${isDir ? "/" : ""}`;
}

/** 目录自身 + 直接子项的 multistatus（Depth: 1 口径） */
function propfindXml(base: string, store: Map<string, FakeDavNode>, rel: string): string {
  const self = store.get(rel);
  if (self === undefined) return "";
  const entries: Array<{ rel: string; node: FakeDavNode }> = [{ rel, node: self }];
  if (self.isDir) {
    for (const [key, node] of store) {
      if (key === rel || key === "") continue;
      const prefix = rel === "" ? "" : `${rel}/`;
      if (!key.startsWith(prefix) || key.slice(prefix.length).includes("/")) continue;
      entries.push({ rel: key, node });
    }
  }
  const responses = entries
    .map(
      ({ rel: entryRel, node }) =>
        `<d:response><d:href>${hrefOf(base, entryRel, node.isDir)}</d:href><d:propstat><d:prop><d:resourcetype>${
          node.isDir ? "<d:collection/>" : ""
        }</d:resourcetype>${node.isDir ? "" : `<d:getcontentlength>${node.bytes.length}</d:getcontentlength>`}<d:getlastmodified>${new Date(
          node.mtime,
        ).toUTCString()}</d:getlastmodified></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>`,
    )
    .join("");
  return `<?xml version="1.0" encoding="utf-8"?><d:multistatus xmlns:d="DAV:">${responses}</d:multistatus>`;
}

/** 装载内存 DAV 到全局 fetch（base = 云盘根配置值） */
export function stubFakeDav(base: string): FakeDav {
  const dav: FakeDav = {
    store: new Map([["", { isDir: true, bytes: new Uint8Array(), mtime: Date.now() }]]),
    calls: [],
    deleteFailure: null,
    moveFailure: null,
  };
  const spy = vi.fn((input: unknown, init?: RequestInit) => {
    const method = String(init?.method ?? "GET");
    const rel = relOfUrl(base, String(input));
    const headers = (init?.headers ?? {}) as Record<string, string>;
    const destination = headers.Destination === undefined ? undefined : relOfUrl(base, headers.Destination);
    dav.calls.push({ method, path: rel, ...(destination !== undefined ? { destination } : {}) });
    const node = dav.store.get(rel);

    switch (method) {
      case "PROPFIND":
        return Promise.resolve(
          node === undefined
            ? new Response(null, { status: 404 })
            : new Response(propfindXml(base, dav.store, rel), { status: 207 }),
        );
      case "MKCOL": {
        if (node !== undefined) return Promise.resolve(new Response(null, { status: 405 }));
        const parentRel = rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : "";
        if (!dav.store.has(parentRel)) return Promise.resolve(new Response(null, { status: 409 }));
        dav.store.set(rel, { isDir: true, bytes: new Uint8Array(), mtime: Date.now() });
        return Promise.resolve(new Response(null, { status: 201 }));
      }
      case "PUT": {
        const body = init?.body;
        dav.store.set(rel, {
          isDir: false,
          bytes: typeof body === "string" ? new TextEncoder().encode(body) : (body as Uint8Array),
          mtime: Date.now(),
        });
        return Promise.resolve(new Response(null, { status: 201 }));
      }
      case "GET":
        return Promise.resolve(
          node === undefined || node.isDir
            ? new Response(null, { status: 404 })
            : new Response(new Uint8Array(node.bytes), { status: 200 }),
        );
      case "MOVE": {
        if (node === undefined) return Promise.resolve(new Response(null, { status: 404 }));
        if (destination === undefined) return Promise.resolve(new Response(null, { status: 400 }));
        if (dav.moveFailure?.(rel, destination) === true) {
          return Promise.resolve(new Response("forbidden", { status: 403 }));
        }
        if (dav.store.has(destination) && headers.Overwrite === "F") {
          return Promise.resolve(new Response(null, { status: 412 }));
        }
        dav.store.delete(rel);
        dav.store.set(destination, node);
        // 目录改名：连同子孙一起搬（本套用例不用，但保持语义正确）
        for (const key of [...dav.store.keys()]) {
          if (key.startsWith(`${rel}/`)) {
            const moved = `${destination}${key.slice(rel.length)}`;
            dav.store.set(moved, dav.store.get(key) as FakeDavNode);
            dav.store.delete(key);
          }
        }
        return Promise.resolve(new Response(null, { status: 201 }));
      }
      case "DELETE": {
        if (node === undefined) return Promise.resolve(new Response(null, { status: 404 }));
        if (dav.deleteFailure?.(rel) === true) return Promise.resolve(new Response("forbidden", { status: 403 }));
        dav.store.delete(rel);
        for (const key of [...dav.store.keys()]) if (key.startsWith(`${rel}/`)) dav.store.delete(key);
        return Promise.resolve(new Response(null, { status: 204 }));
      }
      default:
        return Promise.resolve(new Response(null, { status: 405 }));
    }
  });
  vi.stubGlobal("fetch", spy);
  return dav;
}
