import { expect } from "vitest";
import { apiRequest } from "./requests.js";
import { tempDirs } from "./temp.js";

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export type RequestBody = undefined | string | number | boolean | null | RequestBody[] | { [key: string]: RequestBody };

export const CASE_DIR = "$caseDir";

export interface HttpErrorCase {
  name: string;
  method: HttpMethod;
  path: string;
  body: RequestBody;
  status: number;
  code: string;
  message: string | RegExp | null;
  fields: string[] | null | "any";
}

export interface HttpTarget {
  request(path: string, init?: RequestInit): Response | Promise<Response>;
}

function resolveCaseDir(value: RequestBody, dir: string): RequestBody {
  if (typeof value === "string") return value.split(CASE_DIR).join(dir);
  if (Array.isArray(value)) return value.map((item) => resolveCaseDir(item, dir));
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, resolveCaseDir(item, dir)]));
  }
  return value;
}

export async function expectHttpError(target: HttpTarget, row: HttpErrorCase): Promise<void> {
  const dir = tempDirs().make();
  const res = await target.request(
    row.path.split(CASE_DIR).join(dir),
    apiRequest(row.method, row.body === undefined ? undefined : resolveCaseDir(row.body, dir)),
  );
  const body = (await res.json()) as { success: boolean; error: { code: string; message: string; fields?: string[] } };
  expect(res.status, row.name).toBe(row.status);
  expect(body.success, row.name).toBe(false);
  expect(body.error.code, row.name).toBe(row.code);
  if (typeof row.message === "string") expect(body.error.message, row.name).toBe(row.message);
  else if (row.message !== null) expect(body.error.message, row.name).toMatch(row.message);
  if (Array.isArray(row.fields)) expect(body.error.fields, row.name).toEqual(row.fields);
  else if (row.fields === null) expect("fields" in body.error, row.name).toBe(false);
}
