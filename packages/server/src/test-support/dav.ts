import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { vi } from "vitest";
import { DAV_BASE, hrefOf, parentOf, relOfUrl } from "./cloud.js";

export interface StoreDavCall { method: string; path: string; localDirExists?: boolean; backupCount?: number; depth?: string; }
export interface StoreDav { dirs: Set<string>; files: Map<string, Uint8Array>; calls: StoreDavCall[]; failPut: boolean; failDelete: boolean; spy: ReturnType<typeof vi.fn>; }

function entryXml(rel: string, isDir: boolean, size: number): string {
  const props = isDir ? "<d:resourcetype><d:collection/></d:resourcetype>" : `<d:resourcetype></d:resourcetype><d:getcontentlength>${size}</d:getcontentlength>`;
  return `<d:response><d:href>${hrefOf(`${DAV_BASE}/ai-editor`, rel, isDir)}</d:href><d:propstat><d:prop>${props}</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>`;
}

function backupsIn(local: string): number {
  try {
    return readdirSync(join(local, ".backups")).length;
  } catch {
    return 0;
  }
}

export function stubStoreDav(options: { localBookDir?: string } = {}): StoreDav {
  const dav: StoreDav = { dirs: new Set([""]), files: new Map(), calls: [], failPut: false, failDelete: false, spy: vi.fn() };
  dav.spy.mockImplementation((input: unknown, init?: RequestInit) => {
    const method = String(init?.method ?? "GET");
    const rel = relOfUrl(DAV_BASE, String(input));
    const headers = (init?.headers ?? {}) as Record<string, string>;
    const local = options.localBookDir;
    dav.calls.push({
      method,
      path: rel,
      ...(local === undefined ? {} : { localDirExists: existsSync(local), backupCount: backupsIn(local), ...(headers.Depth === undefined ? {} : { depth: headers.Depth }) }),
    });
    switch (method) {
      case "PROPFIND": {
        if (!dav.dirs.has(rel)) return Promise.resolve(new Response(null, { status: 404 }));
        const dirs = [...dav.dirs].filter((d) => d !== rel && parentOf(d) === rel);
        const files = [...dav.files.entries()].filter(([f]) => parentOf(f) === rel);
        const xml = `<?xml version="1.0" encoding="utf-8"?><d:multistatus xmlns:d="DAV:">${entryXml(rel, true, 0)}${dirs.map((d) => entryXml(d, true, 0)).join("")}${files.map(([f, bytes]) => entryXml(f, false, bytes.length)).join("")}</d:multistatus>`;
        return Promise.resolve(new Response(xml, { status: 207 }));
      }
      case "MKCOL":
        if (dav.dirs.has(rel)) return Promise.resolve(new Response(null, { status: 405 }));
        dav.dirs.add(rel);
        return Promise.resolve(new Response(null, { status: 201 }));
      case "PUT": {
        if (dav.failPut) return Promise.resolve(new Response(null, { status: 403 }));
        const body = init?.body;
        dav.files.set(rel, typeof body === "string" ? new TextEncoder().encode(body) : new Uint8Array(body as Uint8Array));
        return Promise.resolve(new Response(null, { status: 201 }));
      }
      case "GET": {
        const bytes = dav.files.get(rel);
        return Promise.resolve(bytes === undefined ? new Response(null, { status: 404 }) : new Response(new Uint8Array(bytes), { status: 200 }));
      }
      case "MOVE": {
        const bytes = dav.files.get(rel);
        if (bytes === undefined) return Promise.resolve(new Response(null, { status: 404 }));
        dav.files.delete(rel);
        dav.files.set(relOfUrl(DAV_BASE, headers.Destination ?? ""), bytes);
        return Promise.resolve(new Response(null, { status: 201 }));
      }
      case "DELETE": {
        if (dav.failDelete) return Promise.resolve(new Response(null, { status: 403 }));
        if (dav.files.delete(rel)) return Promise.resolve(new Response(null, { status: 204 }));
        if (!dav.dirs.delete(rel)) return Promise.resolve(new Response(null, { status: 404 }));
        for (const key of [...dav.files.keys()]) if (key.startsWith(`${rel}/`)) dav.files.delete(key);
        for (const key of [...dav.dirs]) if (key.startsWith(`${rel}/`)) dav.dirs.delete(key);
        return Promise.resolve(new Response(null, { status: 204 }));
      }
      default:
        return Promise.resolve(new Response(null, { status: 405 }));
    }
  });
  vi.stubGlobal("fetch", dav.spy);
  return dav;
}
