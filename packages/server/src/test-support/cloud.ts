import { writeCloudConfig } from "../cloud/state.js";
import { vi } from "vitest";

export interface FakeDavNode {
  isDir: boolean;
  bytes: Uint8Array;
  mtime: number;
}

export interface FakeDavCall {
  method: string;
  path: string;
  destination?: string;
}

export interface FakeDav {
  store: Map<string, FakeDavNode>;
  calls: FakeDavCall[];
  deleteFailure: ((rel: string) => boolean) | null;
  moveFailure: ((rel: string, destination: string) => boolean) | null;
}

export function relOfUrl(base: string, input: string): string {
  const pathname = new URL(input).pathname;
  const basePath = `${new URL(base).pathname.replace(/\/+$/, "")}/ai-editor`;
  const rest = pathname.startsWith(basePath) ? pathname.slice(basePath.length) : pathname;
  return rest
    .split("/")
    .filter((s) => s !== "")
    .map((s) => decodeURIComponent(s))
    .join("/");
}

export function hrefOf(base: string, rel: string, isDir: boolean): string {
  const basePath = new URL(base).pathname.replace(/\/+$/, "");
  const encoded = rel
    .split("/")
    .filter((s) => s !== "")
    .map(encodeURIComponent)
    .join("/");
  return encoded === "" ? `${basePath}/` : `${basePath}/${encoded}${isDir ? "/" : ""}`;
}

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

export const DAV_BASE = "https://dav.example.com/dav";

export const WORK_PATH = `${new URL(DAV_BASE).pathname.replace(/\/+$/, "")}/ai-editor`;

export function parentOf(rel: string): string {
  return rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : "";
}

export function configureCloud(): void {
  writeCloudConfig({ url: DAV_BASE, username: "u@example.com", password: "app-pw" });
}
