import { BadRequestException, UnprocessableEntityException } from '@nestjs/common';
import type { Q, Row } from '../database/db';
import { Paged } from './http';

export type Query = Record<string, string | undefined>;
interface ListSpec {
  select: string;
  from: string;
  search?: string[];
  filters?: Record<string, string>; // query key -> column; comma-separated values allowed
  date?: string; // column filtered by ?from=&to=
  sort: Record<string, string>;
  defaultSort: string;
  where?: string[];
  params?: unknown[];
}

const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
export function range(query: Query, defaults?: { from: string; to: string }) {
  const from = query.from || defaults?.from;
  const to = query.to || defaults?.to;
  for (const d of [from, to]) if (d && !isDate(d)) throw new BadRequestException('from/to must be YYYY-MM-DD dates');
  if (from && to && from > to) throw new BadRequestException('from must be on or before to');
  return { from, to };
}
/** Today in Pakistan. */
export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date());
export const monthRange = () => ({ from: today().slice(0, 8) + '01', to: today() });

export async function list(q: Q, query: Query, s: ListSpec, maxLimit = 100) {
  const page = Math.max(1, Math.trunc(Number(query.page)) || 1);
  const limit = Math.min(maxLimit, Math.max(1, Math.trunc(Number(query.limit)) || 20));
  const params = [...(s.params ?? [])];
  const where = [...(s.where ?? [])];
  if (query.search?.trim() && s.search?.length) {
    params.push(`%${query.search.trim().replace(/[\\%_]/g, '\\$&')}%`);
    where.push(`(${s.search.map((c) => `${c} ILIKE $${params.length}`).join(' OR ')})`);
  }
  for (const [key, col] of Object.entries(s.filters ?? {})) {
    if (!query[key]) continue;
    params.push(query[key]!.split(','));
    where.push(`${col}::text = ANY($${params.length})`);
  }
  if (s.date) {
    const { from, to } = range(query);
    if (from) { params.push(from); where.push(`${s.date} >= $${params.length}`); }
    if (to) { params.push(to); where.push(`${s.date} <= $${params.length}`); }
  }
  const w = where.length ? ` WHERE ${where.join(' AND ')}` : '';
  const dir = query.sortOrder?.toLowerCase() === 'asc' ? 'ASC' : 'DESC';
  const sortCol = query.sortBy && Object.hasOwn(s.sort, query.sortBy) ? s.sort[query.sortBy] : undefined;
  const order = sortCol ? `${sortCol} ${dir} NULLS LAST, ${s.defaultSort}` : s.defaultSort;
  const [items, count] = await Promise.all([
    q.many<Row>(`SELECT ${s.select} FROM ${s.from}${w} ORDER BY ${order} LIMIT ${limit} OFFSET ${(page - 1) * limit}`, params),
    q.one(`SELECT count(*) n FROM ${s.from}${w}`, params),
  ]);
  const total = count!.n;
  return new Paged(items, { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) });
}

/** Every record the list filters match, for printing. Refuses rather than leaving some out. */
export async function printable(query: Query, what: string, fetch: (q: Query, max: number) => Promise<Paged<Row>>, max = 1000): Promise<Row[]> {
  const { items, pagination } = await fetch({ ...query, page: '1', limit: String(max) }, max);
  if (!items.length) throw new UnprocessableEntityException(`No ${what} match these filters`);
  if (pagination.total > max) throw new UnprocessableEntityException(`${pagination.total} ${what} match. At most ${max} can be printed at once, so choose shorter dates`);
  return items;
}
/** The filters in use, as shown at the top of a printed list. */
export const usedFilters = (query: Query, shown: [key: string, label: string, value: unknown][]): [string, unknown][] => [...shown.filter(([k]) => query[k]).map(([, l, val]) => [l, val] as [string, unknown]), ...(query.search?.trim() ? [['Search', query.search.trim()] as [string, unknown]] : [])];
