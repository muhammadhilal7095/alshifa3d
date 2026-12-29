'use client';
import useSWR, { mutate } from 'swr';

export type Row = Record<string, any>;
export class ApiError extends Error {
  constructor(message: string, public status: number, public errors: { field: string; message: string }[] = []) { super(message); }
  field(name: string) { return this.errors.find((e) => e.field === name)?.message; }
}
const BASE = '/api/v1';
/** Opens a file or PDF served by the API. */
export const fileUrl = (path: string) => BASE + path;

async function request(method: string, path: string, body?: unknown, key?: string) {
  const form = body instanceof FormData;
  let res: Response;
  try {
    res = await fetch(BASE + path, {
      method, body: body === undefined ? undefined : form ? (body as FormData) : JSON.stringify(body),
      headers: { ...(body !== undefined && !form ? { 'Content-Type': 'application/json' } : {}), ...(key ? { 'Idempotency-Key': key } : {}) },
    });
  } catch { throw new ApiError('Cannot reach the server. Check your connection and try again.', 0); }
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401 && !location.pathname.startsWith('/login') && path !== '/auth/login') location.href = `/login?next=${encodeURIComponent(location.pathname + location.search)}`;
    throw new ApiError(json?.message ?? 'The server had a problem. Please try again.', res.status, json?.errors);
  }
  return json;
}
export const api = {
  get: (p: string) => request('GET', p).then((r) => r.data),
  /** key makes a money request safe to retry: reuse it for the same submission. */
  post: (p: string, b: unknown = {}, key?: string) => request('POST', p, b, key).then((r) => r.data),
  patch: (p: string, b: unknown) => request('PATCH', p, b).then((r) => r.data),
  put: (p: string, b: unknown) => request('PUT', p, b).then((r) => r.data),
  del: (p: string) => request('DELETE', p).then((r) => r.data),
  upload: (p: string, file: File) => { const f = new FormData(); f.append('file', file); return request('POST', p, f).then((r) => r.data); },
};
/** For data fetched ahead: the same shape as useGet keeps, and a refusal never leads to the sign-in page. */
export async function load(path: string) { const res = await fetch(BASE + path); if (!res.ok) throw new Error(String(res.status)); return res.json(); }
/** Pass null to skip loading. */
export function useGet<T = any>(path: string | null) {
  const r = useSWR(path, (p: string) => request('GET', p), { keepPreviousData: true, shouldRetryOnError: false });
  return { data: r.data?.data as T | undefined, pagination: r.data?.meta?.pagination as { page: number; pages: number; total: number } | undefined, error: r.error as ApiError | undefined, loading: r.isLoading };
}
/** After a change, reload whatever is on screen so balances never go stale. */
export const refresh = () => mutate(() => true);
export const qs = (o: Record<string, unknown>) => { const p = new URLSearchParams(); for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v)); const s = p.toString(); return s ? `?${s}` : ''; };
