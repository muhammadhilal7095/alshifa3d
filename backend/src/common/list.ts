import { BadRequestException, UnprocessableEntityException } from '@nestjs/common';
import type { Q, Row } from '../database/db';
import { Paged } from './http';

export type Query = Record<string, string | undefined>;
interface ListSpec {
  select: string;
  from: string;
  /** Columns, or a linked table: [its key here, the table, its columns]. A linked table is searched by itself, which stays fast with many records. */
  search?: (string | [key: string, table: string, columns: string[]])[];
  /** The main table with its short name, as `invoices i`. The rows of the page are chosen from it alone, and only those are then read in full. */
  lean?: string;
  filters?: Record<string, string>; // query key -> column; comma-separated values allowed
  date?: string; // column filtered by ?from=&to=
  moment?: string; // the same for a column that also holds the time
  sort: Record<string, string>;
  defaultSort: string;
  where?: string[];
  params?: unknown[];
}

/** So many matches in a linked table are named; with more, the database joins them itself. */
const MANY = 10_000;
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
    const term = `%${query.search.trim().replace(/[\\%_]/g, '\\$&')}%`, n = params.push(term), found: string[] = [];
    // A linked table is looked through once. Its few matches are then named one by one, and a table without a match costs nothing more.
    const linked = await Promise.all(s.search.map(async (c) => {
      if (typeof c === 'string') return { text: `${c} ILIKE $${n}` };
      const match = c[2].map((x) => `${x} ILIKE $1`).join(' OR '), ids = (await q.many(`SELECT id FROM ${c[1]} WHERE ${match} LIMIT ${MANY + 1}`, [term])).map((r) => r.id);
      return { key: c[0], ids, text: `${c[0]} IN (SELECT id FROM ${c[1]} WHERE ${match.replaceAll('$1', `$${n}`)})` };
    }));
    for (const l of linked) if (!l.ids || l.ids.length > MANY) found.push(l.text); else if (l.ids.length) { params.push(l.ids); found.push(`${l.key} = ANY($${params.length})`); }
    where.push(found.length ? `(${found.join(' OR ')})` : '1=0');
  }
  for (const [key, col] of Object.entries(s.filters ?? {})) {
    if (!query[key]) continue;
    params.push(query[key]!.split(','));
    where.push(`${col}::text = ANY($${params.length})`);
  }
  if (s.moment) {
    const { from, to } = range(query);
    if (from) { params.push(from); where.push(`${s.moment} >= $${params.length}::date`); }
    if (to) { params.push(to); where.push(`${s.moment} < $${params.length}::date + interval '1 day'`); }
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
  const as = s.lean?.split(' ')[1], pick = `ORDER BY ${order} LIMIT ${limit} OFFSET ${(page - 1) * limit}`;
  // Every table named with a dot must be the main one, or the whole join is needed to choose the rows.
  const alone = as && (!sortCol || sortCol.includes('.')) && [...`${w} ${order}`.replace(/'[^']*'/g, '').matchAll(/\b(\w+)\.\w/g)].every((x) => x[1] === as), from = alone ? s.lean! : s.from;
  const rows = async () => {
    if (!alone) return q.many<Row>(`SELECT ${s.select} FROM ${s.from}${w} ${pick}`, params);
    const ids = (await q.many(`SELECT ${as}.id FROM ${from}${w} ${pick}`, params)).map((r) => r.id);
    return ids.length ? q.many<Row>(`SELECT ${s.select} FROM ${s.from} WHERE ${as}.id = ANY($1) ORDER BY ${order}`, [ids]) : [];
  };
  const [items, count] = await Promise.all([rows(), q.one(`SELECT count(*) n FROM ${from}${w}`, params)]);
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
